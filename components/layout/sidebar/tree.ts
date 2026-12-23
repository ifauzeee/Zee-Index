import type { FlatTree, FolderNode } from "./types";

/**
 * Replaces the children of a node. Known children keep their expanded state
 * and pick up a new name.
 */
export function attachChildren(
  tree: FlatTree,
  parentId: string,
  children: FolderNode[],
): FlatTree {
  const next = { ...tree };
  next[parentId] = {
    ...next[parentId],
    childIds: children.map((child) => child.id),
    isLoading: false,
    hasLoaded: true,
  };
  for (const child of children) {
    const known = next[child.id];
    next[child.id] = known
      ? { ...known, name: child.name, parentId, isProtected: child.isProtected }
      : child;
  }
  return next;
}

/** Loaded folders whose children are on screen, starting at `rootId`. */
export function visibleLoadedFolders(tree: FlatTree, rootId: string): string[] {
  const node = tree[rootId];
  if (!node?.hasLoaded || !node.isExpanded) return [];
  return [
    rootId,
    ...node.childIds.flatMap((id) => visibleLoadedFolders(tree, id)),
  ];
}

/** Makes every folder outside `keep` load again the next time it opens. */
export function forgetChildren(tree: FlatTree, keep: string[]): FlatTree {
  return Object.fromEntries(
    Object.entries(tree).map(([id, node]) => [
      id,
      node.hasLoaded && !keep.includes(id)
        ? { ...node, childIds: [], hasLoaded: false, isExpanded: false }
        : node,
    ]),
  );
}
