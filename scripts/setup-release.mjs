// 一次性设置发版密钥：生成更新签名和 Android 签名，存进 GitHub Secrets，并把公开部分写进仓库。
// 双击 scripts/setup-release.cmd 运行。可以重复运行：已有的密钥只会沿用，不会覆盖。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

const ROOT = resolve(import.meta.dirname, "..");
const GITHUB_REPO = "wayner6/DoLaToDo";
const KEY_DIR = process.env.DOLATODO_KEY_DIR || join(homedir(), "DoLaToDo-Keys");
const GH = process.env.GH_BIN || "gh";
const GITEE_API = process.env.GITEE_API || "https://gitee.com/api/v5";
const FILES = {
  minisign: join(KEY_DIR, "dolatodo-update.key"),
  minisignPub: join(KEY_DIR, "dolatodo-update.pub"),
  keystore: join(KEY_DIR, "dolatodo-android.p12"),
  publicKey: join(ROOT, "apps/desktop/src-tauri/update-public-key.txt"),
  certificate: join(ROOT, "apps/mobile/release-cert-sha256.txt"),
  gitee: join(ROOT, "packages/core/src/sync/giteeRepo.json"),
};

class SetupError extends Error {}
const fail = (message) => {
  throw new SetupError(message);
};

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();

async function ask(question, secret = false) {
  // 通过 readline 显示问题，按退格重绘这一行时才不会把问题擦掉
  rl.setPrompt(question);
  if (rl.closed) process.stdout.write(question);
  else rl.prompt();
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write("\n");
  if (done) fail("输入中断，没有完成设置");
  return value.trim();
}

function run(command, args, { input, env, encoding = "utf8" } = {}) {
  return spawnSync(command, args, {
    input,
    encoding,
    env: { ...process.env, ...env },
    windowsHide: true,
  });
}

function findMinisign() {
  const candidates = [
    "minisign",
    "D:/Softwares/Minisign/minisign-win64/x86_64/minisign.exe",
    join(process.env.LOCALAPPDATA ?? "", "Microsoft/WinGet/Links/minisign.exe"),
  ];
  return candidates.find((c) => !run(c, ["-v"]).error);
}

function checkTools() {
  if (run(GH, ["auth", "status"]).status !== 0) {
    fail("GitHub 命令行工具 gh 没有安装或没有登录。请先在终端运行 gh auth login");
  }
  if (run("keytool", ["-help"]).error) {
    fail("没有找到 keytool。请先安装 Java 17（Temurin）");
  }
  const minisign = findMinisign();
  if (!minisign) {
    fail("没有找到 minisign。请先运行 winget install jedisct1.minisign，然后重新双击本脚本");
  }
  return minisign;
}

async function askPassword(existing) {
  if (existing) return ask("请输入之前设置的密钥密码（输入时不显示）：", true);
  console.log("\n请设置一个密钥密码：至少 10 位，只用英文字母、数字和常见符号。");
  console.log("它和密钥文件一样重要，请记在密码管理器里。");
  for (;;) {
    const password = await ask("密码（输入时不显示）：", true);
    // 引号、反斜杠和 $ 会在构建命令里被改写
    if (!/^[A-Za-z0-9!@#%^*()_+=.,:;?~-]{10,}$/.test(password)) {
      console.log("密码不符合要求：至少 10 位，不能有空格、引号、反斜杠、$、& 或中文。");
      continue;
    }
    if ((await ask("再输入一次：", true)) === password) return password;
    console.log("两次输入不一致，请重新设置。");
  }
}

function createKeys(minisign, password) {
  if (!existsSync(FILES.minisign)) {
    // -E：GitHub Actions 上的 minisign 和旧版客户端只支持 Ed25519
    const made = run(
      minisign,
      ["-G", "-E", "-p", FILES.minisignPub, "-s", FILES.minisign],
      { input: `${password}\n${password}\n` },
    );
    if (made.status !== 0) fail(`生成更新签名密钥失败：${made.stderr || made.stdout}`);
  }
  if (!existsSync(FILES.keystore)) {
    const made = run(
      "keytool",
      [
        "-genkeypair", "-alias", "dolatodo", "-keyalg", "RSA", "-keysize", "4096",
        "-validity", "36500", "-storetype", "PKCS12", "-dname", "CN=DoLaToDo",
        "-keystore", FILES.keystore, "-storepass:env", "SETUP_PASSWORD",
      ],
      { env: { SETUP_PASSWORD: password } },
    );
    if (made.status !== 0) fail(`生成 Android 签名密钥失败：${made.stdout || made.stderr}`);
  }
}

/** 真正签一次名、读一次证书，确认密码正确，并返回可以公开的部分 */
function readPublicParts(minisign, password) {
  const publicKey = readFileSync(FILES.minisignPub, "utf8").trim().split(/\r?\n/).pop();
  if (!/^RW[Q-T][A-Za-z0-9+/]{53}$/.test(publicKey)) fail("更新签名公钥的格式不对，应以 RW 开头");
  const probe = join(KEY_DIR, "password-check.txt");
  try {
    writeFileSync(probe, "DoLaToDo");
    const signed = run(minisign, ["-S", "-s", FILES.minisign, "-m", probe], {
      input: `${password}\n`,
    });
    if (signed.status !== 0) fail("密码不正确，无法使用已有的更新签名密钥");
    if (run(minisign, ["-V", "-P", publicKey, "-m", probe]).status !== 0) {
      fail("更新签名的公钥和私钥不配对");
    }
  } finally {
    rmSync(probe, { force: true });
    rmSync(`${probe}.minisig`, { force: true });
  }
  const cert = run(
    "keytool",
    ["-exportcert", "-alias", "dolatodo", "-keystore", FILES.keystore, "-storepass:env", "SETUP_PASSWORD"],
    { env: { SETUP_PASSWORD: password }, encoding: "buffer" },
  );
  if (cert.status !== 0) fail("密码不正确，无法读取已有的 Android 签名密钥");
  return { publicKey, certificate: createHash("sha256").update(cert.stdout).digest("hex") };
}

/** 去掉说明行后的内容；已经发布过的公钥和指纹不能随意替换 */
const configured = (file) =>
  readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith("#"))
    .join("")
    .trim();

function writeConfigured(file, value) {
  const notes = readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.startsWith("#"));
  writeFileSync(file, `${[...notes, value].join("\n")}\n`);
}

async function askGitee() {
  const current = JSON.parse(readFileSync(FILES.gitee, "utf8"));
  console.log("\nGitee 仓库地址，例如 https://gitee.com/你的用户名/DoLaToDo");
  if (current.owner) console.log(`现在用的是 ${current.owner}/${current.repo}`);
  for (;;) {
    const url = await ask("仓库地址（暂时不设置就直接按回车）：");
    if (!url) return null;
    const match = /^https:\/\/gitee\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url);
    if (!match) {
      console.log("地址格式不对，请从浏览器地址栏复制仓库首页的地址。");
      continue;
    }
    const [, owner, repo] = match;
    const token = await ask("Gitee 私人令牌（粘贴后按回车，不显示）：", true);
    const problem = await checkGitee(owner, repo, token);
    if (!problem) return { owner, repo, token };
    console.log(problem);
  }
}

async function checkGitee(owner, repo, token) {
  const get = (query) =>
    fetch(`${GITEE_API}/repos/${owner}/${repo}${query}`, { signal: AbortSignal.timeout(30_000) });
  try {
    const mine = await get(`?access_token=${encodeURIComponent(token)}`);
    if (mine.status === 401) return "令牌无效，请重新生成并粘贴。";
    if (!mine.ok) return `没有找到仓库 ${owner}/${repo}（HTTP ${mine.status}），请检查地址。`;
    const info = await mine.json();
    if (info.permission && !info.permission.push) return "这个令牌的账号不能修改该仓库。";
    if (!info.default_branch) return "仓库还是空的，请先在 Gitee 网页上给它添加一个 README 文件。";
    // 不带令牌再查一次，确认朋友不登录也能下载
    if (!(await get("")).ok) return "仓库还不是公开的，请在 Gitee 的“管理”里改为开源。";
    return "";
  } catch (err) {
    return `连不上 Gitee：${err.message}`;
  }
}

function saveSecret(name, value) {
  const saved = run(GH, ["secret", "set", name, "-R", GITHUB_REPO], { input: value });
  if (saved.status !== 0) fail(`保存 ${name} 到 GitHub 失败：${saved.stderr}`);
  console.log(`  已保存 ${name}`);
}

async function main() {
  console.log("DoLaToDo 发版密钥设置");
  console.log("密钥和密码只保存在这台电脑和你自己的 GitHub 仓库里，请不要发给任何人或 AI。\n");
  const minisign = checkTools();
  mkdirSync(KEY_DIR, { recursive: true });

  const password = await askPassword(existsSync(FILES.minisign) || existsSync(FILES.keystore));
  console.log("正在准备密钥，需要几秒…");
  createKeys(minisign, password);
  const { publicKey, certificate } = readPublicParts(minisign, password);
  for (const [file, value] of [
    [FILES.publicKey, publicKey],
    [FILES.certificate, certificate],
  ]) {
    const existing = configured(file);
    if (existing && existing !== value) {
      fail(`${KEY_DIR} 里的密钥和软件正在使用的不是同一把。请换回原来的密钥文件再运行`);
    }
  }
  console.log(`密钥已就绪：${KEY_DIR}`);

  const gitee = await askGitee();
  const names = [
    "MINISIGN_SECRET_KEY",
    "MINISIGN_PASSWORD",
    "ANDROID_KEYSTORE_BASE64",
    "ANDROID_KEYSTORE_PASSWORD",
    ...(gitee ? ["GITEE_TOKEN"] : []),
  ];
  console.log(`\n接下来会把这 ${names.length} 项加密保存到 GitHub 仓库 ${GITHUB_REPO} 的 Secrets：`);
  console.log(`  ${names.join("、")}`);
  if (!/^y(es)?$/i.test(await ask("输入 y 确认，其他键取消："))) {
    fail("已取消，GitHub 和仓库文件都没有改动。密钥文件保留，下次运行会继续使用");
  }
  saveSecret("MINISIGN_SECRET_KEY", readFileSync(FILES.minisign, "utf8").trim());
  saveSecret("MINISIGN_PASSWORD", password);
  saveSecret("ANDROID_KEYSTORE_BASE64", readFileSync(FILES.keystore).toString("base64"));
  saveSecret("ANDROID_KEYSTORE_PASSWORD", password);
  if (gitee) saveSecret("GITEE_TOKEN", gitee.token);

  // 全部保存成功后才写公开部分：写了之后，没有密钥就发不了版
  writeConfigured(FILES.publicKey, publicKey);
  writeConfigured(FILES.certificate, certificate);
  if (gitee) {
    const { owner, repo } = gitee;
    writeFileSync(FILES.gitee, `${JSON.stringify({ owner, repo }, null, 2)}\n`);
  }

  console.log("\n设置完成。还有一件事必须由你来做：");
  console.log(`  把整个文件夹 ${KEY_DIR} 复制到 U 盘或其他安全的地方，密码另外记好。`);
  console.log("  丢失后就无法再给已安装的用户推送更新。");
}

try {
  await main();
} catch (err) {
  console.error(`\n没有完成：${err instanceof SetupError ? err.message : err.stack}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
