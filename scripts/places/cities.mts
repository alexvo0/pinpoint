/** A city whose places can be found while typing: its middle, and how far around it we take places. `also`: what else people type. */
export type PlaceCity = { name: string; also?: string[]; country: string; lat: number; lng: number; km: number };

const c = (country: string, name: string, lat: number, lng: number, km: number, ...also: string[]): PlaceCity => ({ name, ...(also.length && { also }), country, lat, lng, km });

/**
 * Add a line here for another city; the next load brings its places in and the app needs no change.
 * Leave out a city whose name is also an ordinary word (Nice, Bath, Cork): it would catch other searches.
 */
export const CITIES: PlaceCity[] = [
  c("NL", "Amsterdam", 52.370, 4.895, 14), c("NL", "Rotterdam", 51.922, 4.479, 13), c("NL", "The Hague", 52.078, 4.300, 11, "Den Haag", "'s-Gravenhage", "Scheveningen"),
  c("NL", "Utrecht", 52.091, 5.122, 11), c("NL", "Eindhoven", 51.441, 5.470, 10), c("NL", "Groningen", 53.219, 6.567, 8),
  c("NL", "Haarlem", 52.381, 4.637, 8), c("NL", "Leiden", 52.160, 4.494, 6), c("NL", "Maastricht", 50.851, 5.691, 7),
  c("BE", "Brussels", 50.847, 4.352, 13, "Bruxelles", "Brussel"), c("BE", "Antwerp", 51.220, 4.402, 12, "Antwerpen", "Anvers"), c("BE", "Ghent", 51.054, 3.725, 8, "Gent", "Gand"),
  c("BE", "Bruges", 51.209, 3.225, 8, "Brugge"), c("BE", "Leuven", 50.879, 4.701, 6, "Louvain"), c("BE", "Liège", 50.633, 5.568, 8, "Luik"),
  c("GB", "London", 51.507, -0.128, 25), c("GB", "Edinburgh", 55.953, -3.188, 10), c("GB", "Manchester", 53.481, -2.242, 12),
  c("FR", "Paris", 48.857, 2.352, 14), c("FR", "Lyon", 45.760, 4.840, 9), c("DE", "Berlin", 52.517, 13.389, 18), c("DE", "Hamburg", 53.551, 9.994, 13),
  c("DE", "Munich", 48.137, 11.575, 12, "München", "Muenchen"), c("DE", "Cologne", 50.938, 6.957, 11, "Köln", "Koeln"), c("ES", "Madrid", 40.417, -3.703, 13), c("ES", "Barcelona", 41.387, 2.170, 12),
  c("PT", "Lisbon", 38.722, -9.139, 13, "Lisboa"), c("PT", "Porto", 41.150, -8.611, 10), c("IT", "Rome", 41.893, 12.483, 13, "Roma"), c("IT", "Milan", 45.464, 9.190, 11, "Milano"),
  c("AT", "Vienna", 48.208, 16.372, 12, "Wien"), c("DK", "Copenhagen", 55.676, 12.568, 11, "København", "Kobenhavn"), c("SE", "Stockholm", 59.329, 18.069, 12), c("NO", "Oslo", 59.913, 10.739, 10),
  c("IE", "Dublin", 53.350, -6.260, 12), c("CZ", "Prague", 50.087, 14.421, 11, "Praha"), c("HU", "Budapest", 47.498, 19.040, 12), c("PL", "Warsaw", 52.232, 21.007, 12, "Warszawa"),
  c("GR", "Athens", 37.984, 23.728, 12, "Athina"), c("CH", "Zurich", 47.374, 8.541, 9, "Zürich"),
  c("ZA", "Cape Town", -33.925, 18.424, 28, "Kaapstad"), c("ZA", "Stellenbosch", -33.934, 18.860, 8), c("ZA", "Johannesburg", -26.145, 28.041, 22, "Joburg", "Jozi", "Sandton"), c("ZA", "Pretoria", -25.747, 28.229, 16, "Tshwane"),
  c("ZA", "Durban", -29.858, 31.022, 18, "Umhlanga"), c("ZA", "Gqeberha", -33.960, 25.602, 13, "Port Elizabeth"),
];
