export declare function finishVerification(options: {
  failure?: { error: unknown };
  cleanup: () => Promise<void>;
  close: readonly (() => Promise<void>)[];
}): Promise<void>;
