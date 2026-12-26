import { describe, expect, it } from "vitest";
import { prisma } from "./setup.js";

describe("test harness", () => {
  it("connects to the isolated test database", async () => {
    const result = await prisma.$queryRaw<{ current_database: string }[]>`
      SELECT current_database()
    `;

    const configuredDatabase = new URL(process.env.DATABASE_URL_TEST!).pathname.replace(/^\/+/, "");
    expect(result[0]?.current_database).toBe(configuredDatabase);
  });
});
