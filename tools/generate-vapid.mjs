import { generateKeyPairSync } from "node:crypto";
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" });
const priv = privateKey.export({ format: "jwk" });
const dec = s => Buffer.from(s.replace(/-/g,"+").replace(/_/g,"/"),"base64");
const raw = Buffer.concat([Buffer.from([4]),dec(pub.x),dec(pub.y)]);
console.log(JSON.stringify({ publicKey: raw.toString("base64url"), privateJwk: priv }));
