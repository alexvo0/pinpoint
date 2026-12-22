"use client";

import { useRef } from "react";
import { SealCheck } from "@phosphor-icons/react";
import { ListAbout, type About } from "@/components/list-about";
import { MoreMenu } from "@/components/more-menu";
import type { Mark } from "@/lib/list-mark";

/** The three dots on a list. Each item opens its own panel. */
export function ListMenu({ mark, about }: { mark: Mark | null; about: About }) {
  const who = useRef<HTMLDialogElement>(null);
  return (
    <>
      <MoreMenu label="More about this list" items={[
        { label: "Who is behind this list?", icon: <SealCheck size={21} />, onSelect: () => who.current?.showModal() },
      ]} />
      <ListAbout ref={who} mark={mark} about={about} />
    </>
  );
}
