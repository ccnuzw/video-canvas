import { expect, test } from "bun:test";

import { collaborationCapabilities } from "@/components/canvas-workbench/canvas-session";

test("collaboration edit, generation, library and management permissions are independent", () => {
  const member = collaborationCapabilities("editor", false, true);
  expect(member.has("edit-graph")).toBe(true);
  expect(member.has("copy-to-library")).toBe(true);
  expect(member.has("task-history")).toBe(true);
  expect(member.has("generate")).toBe(false);
  expect(member.has("manage-members")).toBe(false);
  expect(collaborationCapabilities("owner", true, true).has("manage-members")).toBe(true);
});
