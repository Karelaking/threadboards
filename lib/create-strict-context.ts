"use client";

import * as React from "react";

/**
 * Creates a strictly typed React context pair that throws a clear error when consumed
 * outside its provider, avoiding repeated nullable checks or non-null assertions.
 */
export function createStrictContext<T>(displayName: string): {
  Provider: React.Provider<T | null>;
  useContext: () => T;
} {
  const Context = React.createContext<T | null>(null);
  Context.displayName = displayName;

  function useStrictContext(): T {
    const value = React.useContext(Context);
    if (value === null) {
      throw new Error(`use${displayName} must be used within a ${displayName}Provider.`);
    }
    return value;
  }

  return {
    Provider: Context.Provider,
    useContext: useStrictContext,
  };
}
