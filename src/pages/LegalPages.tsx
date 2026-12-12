import { Link } from '@tanstack/react-router'
import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  FileText,
  Heart,
  Image,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import lazusWordmark from '../assets/lazus-wordmark.webp'
import { LiquidSilkBackground } from '../components/ui/LiquidSilkBackground'

// Track tab switches between /privacy and /terms so switching tabs crossfades
// instead of replaying the full bottom-to-top sheet entrance.
let lastLegalShellUnmountAt = 0

interface SummaryPill {
  icon: ReactNode
  accentClass: string
  title: string
  description: string
}

interface LegalSectionCardProps {
  icon: ReactNode
  accentClass: string
  title: string
  children: ReactNode
}

function LegalSectionCard({ icon, accentClass, title, children }: LegalSectionCardProps) {
  return (
    <section className="rounded-[24px] border border-white/72 bg-white/50 p-5 shadow-[0_12px_32px_rgba(42,24,41,0.08)] backdrop-blur-md space-y-2.5">
      <div className="flex items-center gap-2.5">
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-xs ${accentClass}`}
        >
          {icon}
        </span>
        <h2 className="font-brand-tagline text-[16px] font-bold tracking-[-0.015em] text-[#1F0F1E]">
          {title}
        </h2>
      </div>
      <div className="space-y-2 text-[13.5px] font-ui-soft leading-relaxed text-[#241223]/90 pl-[42px]">
        {children}
      </div>
    </section>
  )
}

function LegalPageShell({
  activeTab,
  title,
  subtitle,
  updatedAt,
  summaryPills,
  children,
}: {
  activeTab: 'privacy' | 'terms'
  title: string
  subtitle: string
  updatedAt: string
  summaryPills: SummaryPill[]
  children: ReactNode
}) {
  const shouldReduceMotion = useReducedMotion()
  const [isTabSwitch] = useState(() => Date.now() - lastLegalShellUnmountAt < 250)

  useEffect(() => {
    return () => {
      lastLegalShellUnmountAt = Date.now()
    }
  }, [])

  const sheetInitial = shouldReduceMotion
    ? { y: 0 }
    : isTabSwitch
      ? { y: 6 }
      : { y: 28 }

  const sheetTransition = shouldReduceMotion
    ? { duration: 0 }
    : isTabSwitch
      ? { duration: 0.16, ease: 'easeOut' as const }
      : { duration: 0.26, ease: [0.22, 1, 0.36, 1] as const }

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-transparent text-[#1F0F1E] pt-safe pb-safe">
      {/* Live Liquid Crystal silk background (persisted seamlessly from /login & /register) */}
      <LiquidSilkBackground />

      {/* Sticky Translucent Liquid Glass Header */}
      <header className="sticky top-0 z-20 border-b border-white/45 bg-white/32 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-3">
          <Link
            to="/"
            aria-label="Volver a LazUs"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/75 bg-white/55 text-[#1F0F1E] shadow-xs backdrop-blur-md transition-all hover:bg-white/80 active:scale-95"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--brand-magenta)]" />
          </Link>

          <Link to="/" className="flex items-center">
            <img
              src={lazusWordmark}
              alt="LazUs"
              className="h-7 w-auto object-contain select-none drop-shadow-[0_4px_10px_rgba(31,15,30,0.12)]"
            />
          </Link>

          <div className="h-9 w-9" aria-hidden="true" />
        </div>
      </header>

      <motion.main
        initial={sheetInitial}
        animate={{ y: 0 }}
        transition={sheetTransition}
        className="relative z-10 mx-auto w-full max-w-2xl px-4 pt-6 pb-12 space-y-5 will-change-transform"
      >
        {/* Segmented Pill Toggle */}
        <div className="flex justify-center">
          <nav
            aria-label="Documentos legales"
            className="inline-flex items-center gap-1 rounded-full border border-white/70 bg-white/38 p-1 shadow-[0_8px_24px_rgba(42,24,41,0.08)] backdrop-blur-xl"
          >
            <Link
              to="/privacy"
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-ui-soft font-semibold transition-all ${
                activeTab === 'privacy'
                  ? 'bg-white/88 text-[#1F0F1E] shadow-sm'
                  : 'text-[#2A1829]/80 hover:text-[#1F0F1E]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-magenta)]" />
              <span>Privacidad</span>
            </Link>
            <Link
              to="/terms"
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-ui-soft font-semibold transition-all ${
                activeTab === 'terms'
                  ? 'bg-white/88 text-[#1F0F1E] shadow-sm'
                  : 'text-[#2A1829]/80 hover:text-[#1F0F1E]'
              }`}
            >
              <FileText className="h-3.5 w-3.5 text-[#6D3FD6]" />
              <span>Condiciones</span>
            </Link>
          </nav>
        </div>

        {/* Hero Title */}
        <div className="text-center space-y-1.5 px-2">
          <p className="text-[11px] font-ui-soft font-semibold uppercase tracking-[0.12em] text-[#3A1E37]/80">
            Actualizado · {updatedAt}
          </p>
          <h1 className="font-brand-tagline text-[26px] sm:text-[30px] font-bold tracking-[-0.025em] text-[#1F0F1E] drop-shadow-[0_2px_10px_rgba(255,255,255,0.45)]">
            {title}
          </h1>
          <p className="text-[13.5px] font-ui-soft text-[#2A1829]/85 max-w-md mx-auto">
            {subtitle}
          </p>
        </div>

        {/* Quick Summary Bento Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {summaryPills.map((item) => (
            <div
              key={item.title}
              className="rounded-[20px] border border-white/70 bg-white/46 p-3.5 shadow-[0_10px_28px_rgba(42,24,41,0.08)] backdrop-blur-md flex sm:flex-col items-center sm:items-start gap-3 sm:gap-2"
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow-xs ${item.accentClass}`}
              >
                {item.icon}
              </span>
              <div className="space-y-0.5">
                <p className="text-[13px] font-semibold text-[#1F0F1E] leading-tight">
                  {item.title}
                </p>
                <p className="text-[11.5px] font-ui-soft leading-snug text-[#2A1829]/85">
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Legal Sections */}
        <div className="space-y-3.5">{children}</div>

        {/* Contact Pill Footer */}
        <footer className="pt-2">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-[22px] border border-white/72 bg-white/48 px-5 py-4 backdrop-blur-md shadow-[0_10px_28px_rgba(42,24,41,0.08)] text-center sm:text-left">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/80 text-[#C82874] shadow-xs">
                <Mail className="h-4 w-4" />
              </span>
              <div className="text-xs font-ui-soft text-[#2A1829]/85">
                <p className="font-semibold text-[#1F0F1E]">¿Dudas o solicitud de borrado?</p>
                <p>Escríbenos directamente y te respondemos.</p>
              </div>
            </div>
            <a
              href="mailto:hola@lazus.app"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/85 bg-white/80 px-4 py-2 text-xs font-ui-soft font-semibold text-[var(--brand-magenta)] shadow-xs transition-all hover:bg-white hover:shadow-sm"
            >
              hola@lazus.app
            </a>
          </div>
        </footer>
      </motion.main>
    </div>
  )
}

export function PrivacyPolicyPage() {
  return (
    <LegalPageShell
      activeTab="privacy"
      title="Política de Privacidad"
      subtitle="Tus recuerdos y datos están hechos para quedarse entre ustedes dos."
      updatedAt="diciembre 2026"
      summaryPills={[
        {
          icon: <Lock className="h-4 w-4" />,
          accentClass: 'bg-white/80 text-[#C82874]',
          title: 'Solo entre dos',
          description: 'Sin perfiles públicos, sin feed abierto y sin anuncios.',
        },
        {
          icon: <Image className="h-4 w-4" />,
          accentClass: 'bg-white/80 text-[#6D3FD6]',
          title: 'Bóveda privada',
          description: 'Fotos y audios en almacenamiento privado con enlaces temporales.',
        },
        {
          icon: <KeyRound className="h-4 w-4" />,
          accentClass: 'bg-white/80 text-[#158057]',
          title: 'Google mínimo',
          description: 'Solo nombre y correo para iniciar sesión. Nada más.',
        },
      ]}
    >
      <LegalSectionCard
        icon={<Heart className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#C82874]"
        title="1. Qué es LazUs"
      >
        <p>
          LazUs es una aplicación web progresiva (PWA) privada diseñada exclusivamente para dos
          personas vinculadas como pareja. No es una red social pública ni comercializa datos
          personales.
        </p>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<Database className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#6D3FD6]"
        title="2. Datos que recopilamos"
      >
        <ul className="list-disc pl-4 space-y-1.5">
          <li>
            <strong className="text-[#1F0F1E]">Cuenta y acceso:</strong> correo electrónico, nombre
            visible y, si eliges iniciar sesión con Google, tu identificador básico de perfil
            (nombre y correo).
          </li>
          <li>
            <strong className="text-[#1F0F1E]">Contenido de la pareja:</strong> respuestas a
            actividades diarias, fotos, notas de voz, dibujos, canciones seleccionadas, toques de
            afecto y fotos del mural mensual que decidas compartir con tu pareja vinculada.
          </li>
          <li>
            <strong className="text-[#1F0F1E]">Datos técnicos mínimos:</strong> zona horaria de la
            pareja, suscripción Web Push (solo si activas notificaciones) y cookies de sesión
            seguras (<code>HttpOnly</code>).
          </li>
        </ul>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<ShieldCheck className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#158057]"
        title="3. Privacidad, almacenamiento y aislamiento"
      >
        <p>
          El contenido de tu pareja es estrictamente privado entre ambos integrantes. Las fotos y
          notas de voz se guardan en almacenamiento privado (Cloudflare R2) sin acceso público y se
          sirven únicamente mediante enlaces firmados de corta duración para usuarios autenticados
          de la misma pareja.
        </p>
        <p>
          En las actividades diarias con revelación mutua, la respuesta de tu pareja nunca se
          entrega hasta que ambos completan la actividad.
        </p>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<KeyRound className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#C25E00]"
        title="4. Uso de datos de Google"
      >
        <p>
          Cuando usas «Continuar con Google», solicitamos únicamente acceso básico a tu perfil y
          correo electrónico para crear o autenticar tu cuenta en LazUs. No vendemos, alquilamos ni
          compartimos tus datos de Google con terceros ni los usamos para publicidad.
        </p>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<Trash2 className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#BE123C]"
        title="5. Conservación y eliminación"
      >
        <p>
          Puedes solicitar la eliminación de tu cuenta y de tus datos asociados escribiendo a{' '}
          <a
            href="mailto:hola@lazus.app"
            className="font-semibold text-[var(--brand-magenta)] hover:underline"
          >
            hola@lazus.app
          </a>
          . También puedes revocar el acceso de LazUs en cualquier momento desde la configuración de
          seguridad de tu cuenta de Google.
        </p>
      </LegalSectionCard>
    </LegalPageShell>
  )
}

export function TermsOfServicePage() {
  return (
    <LegalPageShell
      activeTab="terms"
      title="Condiciones del Servicio"
      subtitle="Reglas simples y claras para cuidar el espacio compartido en LazUs."
      updatedAt="diciembre 2026"
      summaryPills={[
        {
          icon: <Heart className="h-4 w-4" />,
          accentClass: 'bg-white/80 text-[#C82874]',
          title: 'Uso entre dos',
          description: 'Pensado para uso personal entre dos personas de mutuo acuerdo.',
        },
        {
          icon: <Sparkles className="h-4 w-4" />,
          accentClass: 'bg-white/80 text-[#6D3FD6]',
          title: 'Tu contenido es tuyo',
          description: 'Conservas la propiedad de tus fotos, notas y recuerdos.',
        },
        {
          icon: <CheckCircle2 className="h-4 w-4" />,
          accentClass: 'bg-white/80 text-[#158057]',
          title: 'Sin letras chiquitas',
          description: 'Uso responsable y sin sorpresas ni monetización de datos.',
        },
      ]}
    >
      <LegalSectionCard
        icon={<Heart className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#C82874]"
        title="1. Aceptación y uso previsto"
      >
        <p>
          Al crear una cuenta o utilizar LazUs (<code>https://lazus.app</code>), aceptas estas
          Condiciones del Servicio. LazUs está pensada para uso personal y privado entre dos
          personas vinculadas de mutuo acuerdo.
        </p>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<Sparkles className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#6D3FD6]"
        title="2. Tu cuenta y tu contenido"
      >
        <p>
          Conservas la propiedad de todo el contenido que subas o escribas en LazUs (textos, fotos,
          audios y dibujos). Nos otorgas únicamente el permiso técnico necesario para almacenarlo,
          procesarlo y mostrarlo de forma privada a ti y a tu pareja vinculada.
        </p>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<ShieldCheck className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#158057]"
        title="3. Uso responsable"
      >
        <p>
          Te comprometes a no utilizar el servicio para subir contenido ilegal, infringir derechos
          de terceros, intentar acceder a datos de otras parejas o abusar de la infraestructura
          mediante automatizaciones no autorizadas. Podemos aplicar límites razonables de uso para
          proteger la estabilidad del servicio.
        </p>
      </LegalSectionCard>

      <LegalSectionCard
        icon={<CheckCircle2 className="h-4 w-4" />}
        accentClass="bg-white/80 text-[#C25E00]"
        title="4. Disponibilidad y cambios"
      >
        <p>
          LazUs se ofrece «tal cual» y puede actualizarse o mejorarse periódicamente. Haremos
          esfuerzos razonables por mantener la continuidad del servicio y proteger tus recuerdos,
          sin garantizar disponibilidad ininterrumpida en todo momento.
        </p>
      </LegalSectionCard>
    </LegalPageShell>
  )
}
