import Link from "next/link";
import { CaretRight, Eye, GlobeHemisphereWest, HouseLine, Star, User, UsersThree } from "@phosphor-icons/react/dist/ssr";
import type { MyProfile } from "@/lib/data";
import { photoUrl } from "@/lib/images";
import { getFriendsGet, getListsToHide } from "@/lib/profile";
import { ROW } from "@/components/settings-row-style";
import { Row, Rows } from "@/components/settings-rows";
import { PhotoPicker } from "@/components/profile/photo-picker";
import { getMyPlace } from "@/lib/nearby";
import { PlaceForm } from "@/components/profile/place-form";
import { MakerSettings } from "@/components/profile/maker-settings";
import { getMaker } from "@/lib/own-lists-data";
import { AboutYou, HiddenLists, WhoSees } from "@/components/profile/settings-forms";
import { GET_NAME, othersGet } from "@/lib/who-sees";

/** The profile part of Settings: your name and photo, and who sees what. Your lists wait to be counted, so they come along behind the page. */
export async function ProfileSettings({ me }: { me: MyProfile }) {
  const lists = getListsToHide(), [place, maker, friends] = await Promise.all([getMyPlace(), getMaker(), getFriendsGet()]), sees = { friends, others: othersGet(me) }, photo = photoUrl(me.avatar_url);
  return (
    <>
    <Rows title="You">
      <Row icon={<User size={22} weight="duotone" />} at="you" label="Name and photo" now={me.display_name}>
        <div className="mb-3 flex rounded-card border border-edge bg-card p-4">
          <PhotoPicker name={me.display_name || me.username} photo={photo} size={60}>
            <span className="font-medium">{photo ? "Change your photo" : "Add a photo"}</span>
          </PhotoPicker>
        </div>
        <AboutYou name={me.display_name} username={me.username} bio={me.bio ?? ""} />
      </Row>
      <Row icon={<HouseLine size={22} weight="duotone" />} label="Where you live" now={place?.city ?? place?.country ?? "Not shown"}>
        <PlaceForm place={place} />
      </Row>
      {maker && <Row icon={<Star size={22} weight="duotone" />} label="Profile for makers" now={maker.on ? "On" : "Off"}>
        <MakerSettings maker={maker} />
      </Row>}
    </Rows>
    <Rows title="Who sees what">
      <Row icon={<UsersThree size={22} weight="duotone" />} at="friends" label="Friends see" now={GET_NAME[sees.friends]}><WhoSees who="friends" now={sees} /></Row>
      <Row icon={<GlobeHemisphereWest size={22} weight="duotone" />} label="Everyone else sees" now={sees.others === "counts" ? /* The whole of it doesn’t fit on a phone. */ "My lists" : GET_NAME[sees.others]}><WhoSees who="others" now={sees} /></Row>
      <HiddenLists lists={lists} />
      <Link href={`/u/${me.username}?look=friends`} className={ROW}><Eye size={22} weight="duotone" className="text-mut" aria-hidden /><span className="flex-1 font-medium">See what a friend sees</span><CaretRight size={16} className="text-mut" aria-hidden /></Link>
    </Rows>
    </>
  );
}
