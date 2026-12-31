export interface OpensProps {
  /** The page and each campaign. */
  names: readonly { id: string; name: string }[];
  target: string;
  onChoose: (id: string) => void;
}
