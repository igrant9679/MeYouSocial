import { requireMembership } from "@/lib/acl";
import { ProductionHead } from "@/components/ProductionHead";

// Production's pages: their tabs are the stage strip's second row since 2026-12-10 (Production is a group of the Video
// stage in lib/stages.ts), and their head is ProductionHead — on every page but the board, which draws its own.
export default async function ProductionLayout({ children }: { children: React.ReactNode }) {
  await requireMembership();
  return (
    <div>
      <ProductionHead />
      {children}
    </div>
  );
}
