import { describe, expect, it } from "vitest";
import { getNodeRoleStyle } from "../components/repo-atlas/node-role-style";

describe("RepoAtlas diagram role styling", () => {
  it("maps architectural roles to their visual category and badge", () => {
    expect([
      getNodeRoleStyle("entry"),
      getNodeRoleStyle("requests"),
      getNodeRoleStyle("logic"),
      getNodeRoleStyle("data"),
      getNodeRoleStyle("ui"),
      getNodeRoleStyle("jobs"),
    ]).toEqual([
      { className: "atlas-role-entry", label: "Entry" },
      { className: "atlas-role-request", label: "Handler" },
      { className: "atlas-role-logic", label: "Service" },
      { className: "atlas-role-data", label: "Data" },
      { className: "atlas-role-ui", label: "UI" },
      { className: "atlas-role-job", label: "Job" },
    ]);
  });

  it("treats API files as handlers and leaves unknown roles unstyled", () => {
    expect(getNodeRoleStyle(" API ")).toEqual({ className: "atlas-role-request", label: "Handler" });
    expect(getNodeRoleStyle("shared")).toBeUndefined();
    expect(getNodeRoleStyle()).toBeUndefined();
  });
});
