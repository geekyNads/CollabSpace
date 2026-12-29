import { describe, expect, it } from "vitest";
import {
  searchDiagramFiles,
  nextNavigationIndex,
  changeDiagramZoom,
} from "../components/repo-atlas/diagram-navigation";

const files = [
  { id: "1", title: "App", path: "src/App.tsx", role: "UI" },
  { id: "2", title: "Database", path: "src/db.ts", role: "Storage" },
];

describe("Diagram navigation", () => {
  it("matches file names case-insensitively", () => {
    expect(searchDiagramFiles(files, "APP")).toEqual([files[0]]);
  });

  it("matches paths and roles", () => {
    expect(searchDiagramFiles(files, "src/db")).toEqual([files[1]]);
    expect(searchDiagramFiles(files, "storage")).toEqual([files[1]]);
  });

  it("handles empty and unmatched searches", () => {
    expect(searchDiagramFiles(files, " ")).toEqual([]);
    expect(searchDiagramFiles(files, "unknown")).toEqual([]);
  });

  it("wraps keyboard navigation", () => {
    expect(nextNavigationIndex(1, 2, "ArrowDown")).toBe(0);
    expect(nextNavigationIndex(0, 2, "ArrowUp")).toBe(1);
  });

  it("supports Home and End", () => {
    expect(nextNavigationIndex(1, 2, "Home")).toBe(0);
    expect(nextNavigationIndex(0, 2, "End")).toBe(1);
  });

  it("handles empty results", () => {
    expect(nextNavigationIndex(0, 0, "ArrowDown")).toBe(-1);
  });

  it("respects zoom limits", () => {
    expect(changeDiagramZoom(1.8, 1)).toBe(1.8);
    expect(changeDiagramZoom(0.7, -1)).toBe(0.7);
    expect(changeDiagramZoom(1, 1)).toBe(1.2);
  });
});
