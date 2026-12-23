"use client";

import { createContext, useContext } from "react";

const RootFolderContext = createContext("");

export const RootFolderProvider = RootFolderContext.Provider;

/**
 * ID of the Drive root folder. It comes from the server on each page load;
 * reading NEXT_PUBLIC_ROOT_FOLDER_ID in the browser would fix it at build time.
 */
export const useRootFolderId = () => useContext(RootFolderContext);
