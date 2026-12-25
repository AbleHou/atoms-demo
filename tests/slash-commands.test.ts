import { describe, expect, it } from "vitest";
import {
  SLASH_COMMANDS,
  filterSlashCommands,
  parseSlashCommand,
} from "@/lib/slash-commands";

describe("slash-commands", () => {
  it("parses commands with and without arguments", () => {
    expect(parseSlashCommand("/clear")).toEqual({ name: "clear", args: "" });
    expect(parseSlashCommand("  /NEW   修复登录异常  ")).toEqual({
      name: "new",
      args: "修复登录异常",
    });
    expect(parseSlashCommand("/review #18")).toEqual({
      name: "review",
      args: "#18",
    });
  });

  it("returns null for non-slash inputs", () => {
    expect(parseSlashCommand("hello /clear")).toBeNull();
    expect(parseSlashCommand("/")).toBeNull();
    expect(parseSlashCommand("   ")).toBeNull();
  });

  it("filters commands by prefix and description while typing token", () => {
    expect(filterSlashCommands("/")).toHaveLength(SLASH_COMMANDS.length);
    expect(filterSlashCommands("/cl").map((c) => c.name)).toEqual(["clear"]);
    expect(filterSlashCommands("/tr").map((c) => c.name)).toEqual(["trace"]);
    expect(filterSlashCommands("/comp").map((c) => c.name)).toEqual(["compact"]);
    // Once user types a space (entering arguments) or newline, autocomplete hides
    expect(filterSlashCommands("/new my title")).toEqual([]);
    expect(filterSlashCommands("/clear\nnext line")).toEqual([]);
    expect(filterSlashCommands("plain text")).toEqual([]);
  });
});
