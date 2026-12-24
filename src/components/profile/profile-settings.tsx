import { Eye, HouseLine, User } from "@phosphor-icons/react/dist/ssr";
import { getMyProfile } from "@/lib/data";
import { photoUrl } from "@/lib/images";
import { getMyLists } from "@/lib/profile";
import { Row, Rows } from "@/components/settings-rows";
import { PhotoPicker } from "@/components/profile/photo-picker";
import { getMyPlace } from "@/lib/nearby";
import { PlaceForm } from "@/components/profile/place-form";
import { AboutYou, WhoSees } from "@/components/profile/settings-forms";

/** The profile part of Settings: your name and photo, and who sees what. Nothing when signed out. */
export async function ProfileSettings() {
  const me = await getMyProfile();
  if (!me) return null;
  const [lists, place] = await Promise.all([getMyLists(), getMyPlace()]), photo = photoUrl(me.avatar_url);
  return (
    <Rows title="You">
      <Row icon={<User size={22} weight="duotone" />} label="Name and photo" now={me.display_name}>
        <div className="mb-3 flex rounded-card border border-cl bg-card p-4">
          <PhotoPicker name={me.display_name || me.username} photo={photo} size={60}>
            <span className="font-medium">{photo ? "Change your photo" : "Add a photo"}</span>
          </PhotoPicker>
        </div>
        <AboutYou name={me.display_name} username={me.username} bio={me.bio ?? ""} />
      </Row>
      <Row icon={<HouseLine size={22} weight="duotone" />} label="Where you live" now={place?.city ?? place?.country ?? "Not shown"}>
        <PlaceForm place={place} />
      </Row>
      <Row icon={<Eye size={22} weight="duotone" />} label="Who sees my lists" now={me.show_lists ? "Everyone" : "Friends and pins"}>
        <WhoSees open={me.show_lists} lists={lists} />
      </Row>
    </Rows>
  );
}
