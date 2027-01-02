// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
const ROBOT_TIMEOUT_MS = 5_000;

export type RobotAnswer = "ok" | "rejected" | "unreachable";

export async function verifyRobotToken(
  apiBase: string,
  secret: string,
  token: string,
  remoteIp: string | undefined,
): Promise<RobotAnswer> {
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp !== undefined && remoteIp !== "") {
    body.set("remoteip", remoteIp);
  }
  try {
    const response = await fetch(`${apiBase}/turnstile/v0/siteverify`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(ROBOT_TIMEOUT_MS),
    });
    if (!response.ok) {
      return "unreachable";
    }
    const parsed: unknown = await response.json();
    if (typeof parsed !== "object" || parsed === null) {
      return "unreachable";
    }
    return (parsed as { readonly success?: unknown }).success === true ? "ok" : "rejected";
  } catch {
    return "unreachable";
  }
}
