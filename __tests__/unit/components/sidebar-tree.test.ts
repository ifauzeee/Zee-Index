import { expect, it } from "vitest";
import {
  attachChildren,
  forgetChildren,
  visibleLoadedFolders,
} from "@/components/layout/sidebar/tree";
import type { FolderNode } from "@/components/layout/sidebar/types";

const node = (id: string, extra: Partial<FolderNode> = {}): FolderNode => ({
  id,
  name: id,
  parentId: null,
  childIds: [],
  isExpanded: false,
  isLoading: false,
  isProtected: false,
  isFolder: true,
  hasLoaded: false,
  ...extra,
});

const tree = {
  root: node("root", {
    childIds: ["a", "b"],
    isExpanded: true,
    hasLoaded: true,
  }),
  a: node("a", { childIds: ["a1"], isExpanded: true, hasLoaded: true }),
  a1: node("a1"),
  b: node("b", { childIds: ["b1"], hasLoaded: true }),
  b1: node("b1", { isExpanded: true, hasLoaded: true }),
};

it("reloads only folders that are on screen", () => {
  const open = visibleLoadedFolders(tree, "root");
  expect(open).toEqual(["root", "a"]);

  const next = forgetChildren(tree, open);
  expect(next.b).toMatchObject({ childIds: [], hasLoaded: false });
  expect(next.a).toBe(tree.a);
});

it("drops deleted children, renames known ones and keeps them open", () => {
  const next = attachChildren(tree, "root", [
    node("a", { name: "renamed" }),
    node("c"),
  ]);
  expect(next.root.childIds).toEqual(["a", "c"]);
  expect(next.a).toMatchObject({
    name: "renamed",
    isExpanded: true,
    childIds: ["a1"],
  });
});
