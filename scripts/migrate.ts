import { migrate } from "../src/server/db.ts";
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set");
await migrate(url);
console.log("schema is up to date");
