import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { UserProvider } from "@/components/UserContext";
import { Navbar } from "@/components/Navbar";
import { Sidebar } from "@/components/Sidebar";
import { PushRegister } from "@/components/PushRegister";
import { IosInstallBanner } from "@/components/IosInstallBanner";
import { AndroidInstallBanner } from "@/components/AndroidInstallBanner";
import { RematriculaBanner } from "@/components/RematriculaBanner";
import { SenhaProvisoriaBanner } from "@/components/SenhaProvisoriaBanner";
import { AceiteTermosBanner } from "@/components/AceiteTermosBanner";
import { precisaAceitarTermos } from "@/lib/termos";
import { ContratosPendentesBanner } from "@/components/ContratosPendentesBanner";
import { AvisosMensagensProvider, ConviteAtivarAvisos } from "@/components/AvisosMensagens";
import { GuardaVisibilidade } from "@/components/GuardaVisibilidade";
import { areasBloqueadasDoUsuario } from "@/lib/visibilidade-server";
import { etapasDoUsuario } from "@/lib/etapas-usuario";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: session.sub },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      schoolId: true,
      isCoordenacao: true,
      funcao: true,
      senhaProvisoria: true,
      termosVersao: true,
      school: { select: { name: true } },
    },
  });
  if (!user) redirect("/login");
  // As duas consultas não dependem uma da outra: em paralelo, cada troca de tela espera uma ida
  // ao banco a menos.
  const [areasBloqueadas, etapas] = await Promise.all([
    // O que a direção desligou para este perfil (tela Configurações): some do menu e da tela.
    areasBloqueadasDoUsuario(user),
    // Notas/Boletim só no Fundamental I; Relatório individual só na Educação Infantil.
    etapasDoUsuario(user),
  ]);

  return (
    <UserProvider
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId,
        schoolName: user.school.name,
        isCoordenacao: user.isCoordenacao,
        areasBloqueadas,
        funcao: user.funcao,
        senhaProvisoria: user.senhaProvisoria,
        precisaAceitarTermos: precisaAceitarTermos(user.termosVersao),
        etapas,
      }}
    >
      <AvisosMensagensProvider>
        {/* Todas as contas usam o tema colorido das famílias (ver `.tema-familia`
            em globals.css), para a direção e a coordenação verem o app como os
            pais veem. */}
        <div className="tema-familia flex flex-1 flex-col">
          <Navbar />
          <PushRegister />
          <div className="flex flex-1">
            <Sidebar />
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
              <div className="print:hidden">
                <AceiteTermosBanner />
                <SenhaProvisoriaBanner />
                <IosInstallBanner />
                <AndroidInstallBanner />
                <ConviteAtivarAvisos />
                <ContratosPendentesBanner />
                <RematriculaBanner />
              </div>
              <GuardaVisibilidade>{children}</GuardaVisibilidade>
            </main>
          </div>
        </div>
      </AvisosMensagensProvider>
    </UserProvider>
  );
}
