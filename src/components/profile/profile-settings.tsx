import { getMyLists, getMyProfile } from "@/lib/profile";
import { AboutYou, WhoSees } from "@/components/profile/settings-forms";

/** The profile part of Settings: who sees what, and your name. Nothing when signed out. */
export async function ProfileSettings() {
  const me = await getMyProfile();
  if (!me) return null;
  const lists = await getMyLists();
  return (
    <>
      <section className="mt-8" aria-labelledby="who-sees">
        <h2 id="who-sees" className="mb-2 text-sm font-medium text-mut">Who sees what</h2>
        <WhoSees open={me.show_lists} lists={lists} />
      </section>
      <section className="mt-8" aria-labelledby="about-you">
        <h2 id="about-you" className="mb-2 text-sm font-medium text-mut">About you</h2>
        <AboutYou name={me.display_name} username={me.username} bio={me.bio ?? ""} />
      </section>
    </>
  );
}
