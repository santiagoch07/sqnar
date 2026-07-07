import { redirect } from "next/navigation";
import { isAppActiva } from "@/lib/empresa-apps";
import AppHeader from "@/components/AppHeader";

export default async function ComprasLayout({ children }: { children: React.ReactNode }) {
  const activa = await isAppActiva("compras");
  if (!activa) redirect("/upgrade/compras");

  return (
    <>
      <AppHeader
        title="Compras"
        subtitle="Insumos y costos de tu operación"
        tabs={[
          { label: "Compras", href: "/compras" },
          { label: "Insumos", href: "/compras/insumos" },
        ]}
      />
      <div className="px-8 py-6">{children}</div>
    </>
  );
}
