export declare const PUBLIC_HOST: string;
export declare const OPERATION_TEXT: Record<
  string,
  { summary: string; description: string }
>;
export declare function publicDocument<T extends object>(doc: T): T;
export declare function referenceSlug(method: string, route: string): string;
