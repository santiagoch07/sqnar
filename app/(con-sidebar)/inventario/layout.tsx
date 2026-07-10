import { redirect } from "next/navigation";
import { isAppActiva } from "@/lib/empresa-apps";
import AppHeader from "@/components/AppHeader";

export default async function InventarioLayout({ children }: { children: React.ReactNode }) {
  const activa = await isAppActiva("inventario");
  if (!activa) redirect("/upgrade/inventario");

  return (
    <>
      <AppHeader
        title="Inventario"
        subtitle="Insumos y recetas"
        tabs={[
          { label: "Insumos", href: "/inventario" },
          { label: "Recetas", href: "/inventario/recetas" },
        ]}
      />
      <div className="px-8 py-6">{children}</div>
    </>
  );
}
