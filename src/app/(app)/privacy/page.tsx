import type { Metadata } from "next";
import { Check } from "@phosphor-icons/react/dist/ssr";
import { Changed, Folds, Mail, PlainPage } from "@/components/plain-page";
import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy", description: `What ${APP_NAME} keeps about you, who sees it and how to delete it.` };

const SHORT = [
  "Friends see what you log, unless you choose otherwise.",
  "What you paid is only for you.",
  "We don’t save where your phone is.",
  "No adverts, no trackers, and we don’t sell your data.",
  "You can take your logs with you, or delete everything.",
];

/** Every line here is about something the app does: when that changes, this changes along. */
export default function PrivacyPage() {
  return (
    <PlainPage title="Privacy">
      <ul className="mt-5 grid gap-3.5 px-1 text-[17px] leading-snug">
        {SHORT.map((t) => <li key={t} className="flex gap-3"><Check size={20} weight="bold" className="mt-0.5 shrink-0 text-tk" aria-hidden />{t}</li>)}
      </ul>
      <Folds rows={[
        ["Who sees what", <>
          <p><b>Friends</b> see your lists, what you ticked and how you rated it. In Settings you can show them less, and any log can be private.</p>
          <p><b>Everybody else</b> can find your name, username and photo, what you wrote about yourself and what you pinned. In Settings you can show more, or close your profile.</p>
          <p><b>Only you</b> see your notes, dates, photos, who came along and what you paid.</p>
          <p><b>A list you make</b> starts private. Once it is public, anybody can see it with your name, and the notes and photos you put on that list. With a link, anybody who has the link can.</p>
          <p><b>We</b> can open the database. We look at what you add only to repair something, to answer you, or to check what you suggest, add to our lists or make public.</p>
        </>],
        ["What we keep", <>
          <p><b>To sign you in:</b> your email address. If you use Google, also your name and the address of your Google photo.</p>
          <p><b>What you add:</b> your logs with everything you fill in, your lists, friends, photos and settings, and your city if you choose one.</p>
          <p><b>Where you are:</b> only if your phone may tell us. We round it to about a hundred metres, use it to show what is near, and don’t save it. If you add a place that we don’t have, we keep where that place is. Without your phone we guess the city from your internet connection. That city stays in a cookie for six hours.</p>
          <p><b>On your device:</b> cookies that keep you signed in, and the last pages you saw, so they open quickly.</p>
          <p><b>How the app is doing:</b> which sort of page is opened, from which country and on what kind of device, and what goes wrong. Never which list, or who you are. The companies that run our servers keep short technical records, with internet addresses in them.</p>
          <p><b>Why we may:</b> without your account and what you add, the app can’t do what you ask of it. For your location we need your permission, which you can take back on your phone. Keeping the app safe and working is our own legitimate interest.</p>
        </>],
        ["Who helps us", <>
          <p><b>Supabase</b> keeps the data and <b>Vercel</b> runs the app, both in Frankfurt. Vercel also counts the visits.</p>
          <p><b>GitHub</b> makes our nightly copy, which stays at Supabase.</p>
          <p><b>Resend</b> sends the code you sign in with, and receives what you write to us.</p>
          <p><b>Google</b> signs you in, if you choose that.</p>
          <p><b>OpenFreeMap</b> draws the map, so it sees which part you look at.</p>
          <p><b>Geoapify</b>, <b>OpenStreetMap</b> and <b>Photon</b> find places and streets. They get the words you type or the spot of your pin, never who you are.</p>
          <p><b>Claude</b>, made by Anthropic, helps us build and repair the app, and can come across data while it does.</p>
          <p>Some of these are American companies. For them the European rules for sending data to the United States apply: the Data Privacy Framework or the European Commission’s standard contracts.</p>
        </>],
        ["How long", <>
          <p>We keep what you add until you delete it. Delete your account in Settings, and your logs, photos and lists go at once. They are gone from our safety copies within about a month.</p>
          <p>If you remove all your ticks from a list at once, we keep them for thirty days, so you can bring them back.</p>
          <p>Two things can stay, without your name: a place you added that others use too, and a copy of your list for people who followed it, with its notes but without your photos.</p>
          <p>Searches that found nothing and how often a list was opened stay for ninety days, without your name. Emails you send us stay for a year at most.</p>
        </>],
        ["Your rights", <>
          <p>You can see, correct, take along and delete your data. Most of it you do yourself, in Settings. You can also object to how we use it, or ask us to stop for a while.</p>
          <p>Write to <Mail /> and you have an answer within a month.</p>
          <p>Not happy with it? You can complain to the privacy authority of your country. In the Netherlands that is the <a href="https://www.autoriteitpersoonsgegevens.nl/" target="_blank" rel="noopener noreferrer">Autoriteit Persoonsgegevens</a>.</p>
          <p>No computer takes decisions about you here.</p>
        </>],
        ["Who we are", <>
          <p>{APP_NAME} is a small, free project from the Netherlands. Write to <Mail /> about anything.</p>
          <p>If {APP_NAME} ever gets a new owner, your account can move along with it. We tell you before that happens, so you can take your logs with you or delete your account first.</p>
          <p>If something important on this page changes, we tell you in the app.</p>
        </>],
      ]} />
      <Changed on="2 January 2027" />
    </PlainPage>
  );
}
