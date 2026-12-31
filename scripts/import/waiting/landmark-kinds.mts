/**
 * What sort of landmark something is, from what Wikidata calls it, and what is none. In this order: the first that fits.
 * One word, as in the lists of the best sights of a city.
 */
const SORTS: [string, RegExp][] = [
  ["Mosque", /mosque|masjid|külliye|minaret/], ["Synagogue", /synagogue/], ["Monastery", /monaster|abbey|convent|priory|charterhouse|beguinage|hermitage|lavra|vihāra|cloister/],
  ["Temple", /buddhist temple|hindu temple|jain temple|shinto|gurdwara|pagoda|\bwat\b|candi|balinese temple|confuci|taoist|chinese temple|-ji\b|bahá|stupa/],
  ["Church", /church|basilica|chapel|minster|oratory|shrine of our lady|catholic pilgrimage|baptister|collegiate/],
  ["Windmill", /windmill|watermill|polder mill|^mill$|gristmill|smock mill|tower mill/], ["Aqueduct", /aqueduct/], ["Bridge", /bridge|viaduct|footbridge/],
  ["Pyramid", /pyramid/], ["Amphitheatre", /amphitheat|roman theat|ancient greek theat|roman circus|hippodrome/], ["City gate", /city gate|triumphal arch|town gate|^gate$|gatehouse|paifang|torii|gopura/],
  ["City walls", /city wall|defensive wall|town wall|defense line|limes/], ["Fort", /\bfort\b|fortress|citadel|fortification|fortified tower|bastion|kremlin|hillfort|martello|blockhouse|bunker/],
  ["Tomb", /tomb|mausole|türbe|dolmen|necropolis|catacomb|tumulus|burial|hypogeum|passage grave|megalith|barrow|grave\b/], ["Cemetery", /cemetery|churchyard|columbarium|graveyard/],
  ["Baths", /thermae|public bath|hammam|roman bath/], ["Cave", /cave|grotto|rock shelter|cavern/], ["Canyon", /canyon|gorge|ravine/], ["Beach", /beach/], ["Cliff", /cliff|sea stack|headland|promontory/],
  ["Rock formation", /rock formation|natural arch|monolith|inselberg|geological formation|geotope|boulder|hoodoo|natural monument|columnar|glacial erratic/], ["Hot spring", /hot spring|geyser/],
  ["Archaeological site", /archaeolog|ancient (city|roman|greek|egypt)|\bpolis\b|\btell\b|ruin|roman (city|villa|temple|colony|structure|road)|lost city|castrum|paleolithic|neolithic|prehistoric|former settlement|egyptian temple|greek temple|hieron|ziggurat|stone circle|menhir|maya|henge|geoglyph|petroglyph|oppidum|agora|forum\b/],
  ["Botanical garden", /botanical garden|arboretum|botanic/], ["Garden", /garden/], ["Skyscraper", /skyscraper/], ["Tower", /tower|campanile|belfry|steeple|obelisk tower/],
  ["Ferris wheel", /ferris wheel/], ["Fountain", /fountain/], ["Square", /square|plaza|piazza|grand place|zócalo/], ["Memorial", /memorial|holocaust|cenotaph|concentration camp|extermination camp/], ["Statue", /statue|sculpture|equestrian|daibutsu|bust\b/],
  ["Obelisk", /obelisk|victory column|\bstele\b|\bcolumn\b/], ["Market", /market(?! municip)|bazaar|souq|cloth hall/], ["Street", /street|avenue|boulevard|\broad\b|\balley|promenade|thoroughfare|prospekt/], ["Pier", /\bpier\b/],
  ["Town hall", /town hall|city hall|rathaus/], ["Parliament", /parliament|legislative building/], ["Dam", /\bdam\b/], ["Park", /park/], ["Temple", /temple|shrine|sanctuary/],
  ["Monument", /monument/], ["Building", /building|house|hotel|villa|library|architectur|structure|observatory|madrasa|industrial heritage|ensemble|bullring|^gate|hall\b|courthouse|exchange|\bmill\b|casino|department store|power station|gasometer|windmill|crane|lock\b/],
  ["Neighbourhood", /neighbou?rhood|old town|historic district|quarter/], ["Viewpoint", /viewpoint|observation/], ["Landmark", /tourist (attraction|destination)|cultural (property|heritage)|historic site|heritage site|landmark|geographical feature/],
];
/** Has a catalogue of its own, or is on its way to one. */
const ELSEWHERE = /\bcastle\b|palace|château|^(?!.*former).*cathedral|national park(?!s )|\bzoo\b|aquarium|theme park|amusement park|water park|stadium|arena|theatre building|^theatre$|opera house|concert hall|lighthouse|volcan|waterfall|^mountain$|^hill$|ski (resort|area)|mountain range|railway station|metro station|underground station|station building|^lake$|reservoir$|golf|racecourse|velodrome/;
/** Says who owns or uses it, so a bridge with this stays a bridge; without a clear sort it is nothing to see. */
const BESIDES = /hospital|university|organi[sz]ation|business|enterprise|company|school|college|residential|apartment|highway|canal|forest|religious community|railway line|administrative|protected area|nuclear|\btheatre building|opera house|^hill$|palace complex/;
/** Nobody goes there to see it, or it is no single place. */
const NOTHING = /municipalit|^city$|^town$|village|big city|^city or town|district capital|spa town|health resort|kurort|comune|ortsteil|einheitsgemeinde|populated place|locality|town with|town privileges|place with town|city-state|border city|port city|seaside resort|coastal spa|destroyer|u-boat|cruiser|battleship|submarine|aircraft carrier|shipwreck|\bship\b|vessel|hiking trail|ring road|motorway|expressway|website|biosphere|nature reserve|mountain range|island|archipelago|military unit|battle\b|historical (country|region)|empire|dynasty|airport|air base|border barrier|commune|parish$|river|^valley$|peninsula|^bay$|isthmus|desert|wetland|biblical place|inscription|statuette|painting|under construction|proposed|festival|sports club|region|province|county|language|manuscript|tunnel|metro line|tram line|cycling|pilgrimage route|spacecraft|shopping (center|mall)|data cent/;
const ANCIENT = /archaeolog|ruin|former settlement|lost city|\btell\b|ancient city|\bpolis\b|old town|historic district/;
const LIVED_IN = /municipalit|big city|\bship|vessel|liner|comune|commune|spa town|destroyer|cruiser|submarine|capital|populated place|^village|village in|^town$|regional center|largest city|city of japan|special status|metropolis|seaside|island|national park|language|people\b/;
const GENERAL = new Set(["Building", "Landmark", "Monument", "Neighbourhood", "Market", "Street"]);

/** What Wikidata files under something else. */
const BY_HAND: Record<string, string | null> = {
  Q12501: "City walls", Q192134: "Archaeological site", Q685414: "Archaeological site", Q200642: "Archaeological site", Q1292442: "Fort", Q846967: "Archaeological site", Q46232: "Street", Q208177: "Archaeological site",
};

/** `what`: the classes of the thing, in English. Null: not in this catalogue. `ours`: we have it as World Heritage or a landmark, so only what is no place to see at all goes. */
export function landmarkKind(id: string, what: string[], ours = false): string | null {
  if (id in BY_HAND) return BY_HAND[id];
  const all = what.map((w) => w.toLowerCase());
  const besides = all.some((w) => BESIDES.test(w));
  if (!ours && all.some((w) => ELSEWHERE.test(w) && !BESIDES.test(w))) return null;
  // A dead city is one to see, a city where people live is not, however old.
  if (all.some((w) => NOTHING.test(w)) && !(all.some((w) => ANCIENT.test(w)) && !all.some((w) => LIVED_IN.test(w)))) return null;
  const kind = SORTS.find(([, is]) => all.some((w) => is.test(w)))?.[0] ?? null;
  // A museum in a mosque is a mosque. One in "a building" belongs with the museums.
  return kind && GENERAL.has(kind) && (besides || all.some((w) => /museum/.test(w))) ? null : kind;
}
