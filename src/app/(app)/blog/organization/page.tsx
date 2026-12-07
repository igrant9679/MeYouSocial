import { redirect } from "next/navigation";

// The company's description, industry and audience have ONE editor: Brand →
// Company (E-ART-20; one Save for the page since 2026-12-06). This page edited the same fields a second time — and
// its plain description could drift from the rich one Brand keeps. Old links
// land on the section.
export default function OrgProfilePage() {
  redirect("/brand#company");
}
