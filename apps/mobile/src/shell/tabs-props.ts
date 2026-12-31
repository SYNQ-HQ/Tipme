/** One place in the bar at the bottom of a phone. */
export interface TabPlace {
  /** Its part of the address, as the files name it: "(home)". */
  name: string;
  label: string;
  icon: 'home' | 'tips' | 'qr' | 'page' | 'person' | 'shop';
  /** It has something that needs a look. */
  fix?: boolean;
  hidden?: boolean;
}
export interface PlaceTabsProps {
  places: readonly TabPlace[];
  /** There is a place to search from too: (find). */
  search?: boolean;
}
