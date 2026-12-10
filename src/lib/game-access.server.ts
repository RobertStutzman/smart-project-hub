import { createHash } from "node:crypto";

export function playerSessionKey(token: string) {
  return createHash("sha256")
    .update("droptrivia:player:" + token)
    .digest("hex");
}

export function hostSessionKey(token: string) {
  return createHash("sha256")
    .update("droptrivia:host:" + token)
    .digest("hex");
}
