/** AI 工具返回给 agent 的错误码；agent 只需要看 code 就能判断怎么处理 */
export type AgentErrorCode =
  | "APP_NOT_READY"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "USER_DECLINED"
  | "CONFIRMATION_UNSUPPORTED"
  | "INTERNAL";

export class AgentError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AgentError";
  }
}

export function isAgentError(value: unknown): value is AgentError {
  return value instanceof AgentError;
}
