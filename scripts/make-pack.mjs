// 產生「加到我的行程」連結：node scripts/make-pack.mjs 內容.json 檔名
// 內容格式見 src/lib/share.ts。印出來的金鑰不會存檔，也不要提交
import { createCipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** @param {unknown} pack */
export function sealPack(pack) {
  const [key, iv] = [randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv("aes-128-gcm", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(pack), "utf8"), cipher.final()]);
  return { file: Buffer.concat([iv, body, cipher.getAuthTag()]), key: key.toString("base64url") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, id] = process.argv;
  if (!input || !/^[a-z0-9-]+$/.test(id ?? "")) throw new Error("用法：node scripts/make-pack.mjs 內容.json 檔名（小寫英數字）");
  const { file, key } = sealPack(JSON.parse(readFileSync(input, "utf8")));
  mkdirSync("public/packs", { recursive: true });
  writeFileSync(`public/packs/${id}.bin`, file);
  console.log(`#add=${id}.${key}`);
}
