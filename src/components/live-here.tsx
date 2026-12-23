import { getCityGuess } from "@/lib/nearby";
import { LiveHereCard } from "@/components/live-here-card";

/** On Home, once you ticked five things in one city: "Do you live in Amsterdam?" Nothing in every other case. */
export async function NearHomeAsk() {
  const city = await getCityGuess();
  return city && <LiveHereCard key={city.id} id={city.id} name={city.name} />;
}
