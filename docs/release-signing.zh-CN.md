# 更新包签名

桌面端更新时会下载安装包和 `SHA256SUMS.txt`。校验值只能证明下载完整，不能证明来源：如果两者都来自同一个加速源，加速源被入侵后可以一起替换。签名解决的是来源问题：私钥只有你和 GitHub Actions 有，客户端用内置公钥核对。

## 现在的状态

代码和发版流程都已支持签名，但 `apps/desktop/src-tauri/update-public-key.txt` 还没有填公钥，所以签名尚未启用。启用之前：

- 校验文件优先直连 GitHub 获取。
- 只能从加速源取得校验文件时，不会静默安装，只在文件管理器中定位安装包并说明原因。
- 更新地址必须属于本项目的发布页，低于当前版本的安装包会被拒绝。

## 启用步骤

1. 安装 [minisign](https://jedisct1.github.io/minisign/)，在仓库以外的目录生成密钥，并设置密码：

   ```powershell
   minisign -G -p dolatodo.pub -s dolatodo.key
   ```

2. 把 `dolatodo.key` 和密码离线备份。丢失后无法再给已安装的客户端推送更新，用户只能手动下载新版。
3. 在 GitHub 仓库的 Settings → Secrets and variables → Actions 中新建两个 Secret：
   - `MINISIGN_SECRET_KEY`：`dolatodo.key` 的全部内容（两行）
   - `MINISIGN_PASSWORD`：生成时设置的密码
4. 把 `dolatodo.pub` 的第二行（以 `RW` 开头）加到 `update-public-key.txt` 末尾，提交。
5. 照常发版。流程会签名并上传 `SHA256SUMS.txt.minisig`；私钥缺失或与公钥不配对时，发布会在公开之前失败。

私钥绝不能提交到仓库，也不要发给任何 AI 工具。

## 旧版本如何过渡

- 旧版本不认识签名文件，仍按原来的方式更新到第一个带公钥的版本。这一次更新没有签名保护，建议在更新说明里提醒用户从 GitHub 发布页下载。
- 装上带公钥的版本之后，每次更新都必须验签通过。因此启用后的每个版本都要签名，不能再清空公钥。
- 更换密钥时，先用旧私钥发布一个内置新公钥的版本，再改用新私钥。跳过这个版本的用户需要手动下载。
