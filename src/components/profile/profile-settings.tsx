import { Eye, HouseLine, Star, User } from "@phosphor-icons/react/dist/ssr";
import type { MyProfile } from "@/lib/data";
import { photoUrl } from "@/lib/images";
import { getMyLists } from "@/lib/profile";
import { Row, Rows } from "@/components/settings-rows";
import { PhotoPicker } from "@/components/profile/photo-picker";
import { getMyPlace } from "@/lib/nearby";
import { PlaceForm } from "@/components/profile/place-form";
import { MakerSettings } from "@/components/profile/maker-settings";
import { getMaker } from "@/lib/own-lists-data";
import { AboutYou, WhoSees } from "@/components/profile/settings-forms";

/** The profile part of Settings: your name and photo, and who sees what. Your lists wait to be counted, so they come along behind the page. */
export async function ProfileSettings({ me }: { me: MyProfile }) {
  const lists = getMyLists(), [place, maker] = await Promise.all([getMyPlace(), getMaker()]), photo = photoUrl(me.avatar_url);
  return (
    <Rows title="You">
      <Row icon={<User size={22} weight="duotone" />} label="Name and photo" now={me.display_name}>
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
      <Row icon={<Eye size={22} weight="duotone" />} label="Who sees my profile" now={!me.profile_public ? "Friends" : me.show_lists ? "Everyone, all lists" : "Everyone, only pins"}>
        <WhoSees page={me.profile_public} open={me.show_lists} lists={lists} />
      </Row>
      {maker && <Row icon={<Star size={22} weight="duotone" />} label="Profile for makers" now={maker.on ? "On" : "Off"}>
        <MakerSettings maker={maker} />
      </Row>}
    </Rows>
  );
}
