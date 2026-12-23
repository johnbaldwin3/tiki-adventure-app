/** Groups of ingredient styles, in display order (own module so client code can use it without the whole catalog). */
export const FAMILIES = [
  "Rum",
  "Other cane spirits",
  "Gin & genever",
  "Whiskey",
  "Brandy",
  "Agave",
  "Vodka",
  "Liqueurs",
  "Amari, aperitivi & absinthe",
  "Wine, sherry & port",
  "Syrups",
  "Bitters",
  "Juices & purées",
  "Mixers",
  "Other",
] as const;

export type Family = (typeof FAMILIES)[number];
