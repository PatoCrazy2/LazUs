import { Link } from '@tanstack/react-router'
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { GlassPanel } from '../components/ui'

function LegalPageShell({
  title,
  subtitle,
  icon,
  updatedAt,
  otherLink,
  children,
}: {
  title: string
  subtitle: string
  icon: ReactNode
  updatedAt: string
  otherLink: { to: '/privacy' | '/terms'; label: string }
  children: ReactNode
}) {
  return (
    <div className="min-h-[100dvh] w-full bg-[linear-gradient(160deg,#FFF6FA_0%,#F6F2FF_52%,#FFF8F5_100%)] text-[var(--brand-text)] px-4 py-8 sm:py-12">
      <main className="mx-auto w-full max-w-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/85 bg-white/75 px-3.5 py-1.5 text-xs font-ui-soft font-semibold text-[var(--brand-text)] backdrop-blur-md shadow-xs hover:bg-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[var(--brand-magenta)]" />
            <span>Volver a LazUs</span>
          </Link>

          <Link
            to={otherLink.to}
            className="text-xs font-ui-soft font-medium text-[var(--brand-magenta)] hover:underline"
          >
            {otherLink.label}
          </Link>
        </div>

        <GlassPanel radius={30} padding="lg" className="space-y-6 text-left">
          <header className="space-y-2 border-b border-white/75 pb-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/90 bg-[var(--brand-blush)]/75 px-3 py-1 text-[11px] font-ui-soft font-semibold text-[var(--brand-magenta)]">
              {icon}
              <span>LazUs · lazus.app</span>
            </div>
            <h1 className="font-brand-tagline text-2xl sm:text-[26px] font-bold tracking-[-0.02em] text-[var(--brand-text)]">
              {title}
            </h1>
            <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]">
              {subtitle} · Última actualización: {updatedAt}
            </p>
          </header>

          <div className="space-y-5 text-sm font-ui-soft leading-relaxed text-[var(--brand-text)]/90">
            {children}
          </div>

          <footer className="border-t border-white/75 pt-4 text-xs font-ui-soft text-[var(--brand-text-muted)]">
            Contacto y solicitudes de privacidad:{' '}
            <a
              href="mailto:hola@lazus.app"
              className="font-semibold text-[var(--brand-magenta)] hover:underline"
            >
              hola@lazus.app
            </a>
          </footer>
        </GlassPanel>
      </main>
    </div>
  )
}

export function PrivacyPolicyPage() {
  return (
    <LegalPageShell
      title="Política de Privacidad"
      subtitle="Cómo protegemos tus datos y recuerdos en LazUs"
      icon={<ShieldCheck className="h-3.5 w-3.5" />}
      updatedAt="diciembre de 2026"
      otherLink={{ to: '/terms', label: 'Ver Condiciones del Servicio' }}
    >
      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          1. Qué es LazUs
        </h2>
        <p>
          LazUs es una aplicación web progresiva (PWA) privada diseñada exclusivamente para dos
          personas vinculadas como pareja. No es una red social pública ni comercializa datos
          personales.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          2. Datos que recopilamos
        </h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Cuenta y acceso:</strong> correo electrónico, nombre visible y, si eliges
            iniciar sesión con Google, tu identificador básico de perfil de Google (nombre y
            correo).
          </li>
          <li>
            <strong>Contenido de la pareja:</strong> respuestas a actividades diarias, fotos, notas
            de voz, dibujos, canciones seleccionadas, toques de afecto y fotos del mural mensual que
            decidas compartir con tu pareja vinculada.
          </li>
          <li>
            <strong>Datos técnicos mínimos:</strong> zona horaria de la pareja, identificador de
            suscripción Web Push (solo si activas notificaciones) y cookies de sesión seguras
            (<code>HttpOnly</code>).
          </li>
        </ul>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          3. Privacidad, almacenamiento y aislamiento
        </h2>
        <p>
          El contenido de tu pareja es estrictamente privado entre ambos integrantes. Las fotos y
          notas de voz se almacenan en almacenamiento privado (Cloudflare R2) sin acceso público y
          se sirven únicamente mediante enlaces firmados de corta duración para usuarios
          autenticados de la misma pareja. En las actividades diarias con revelación ciega, la
          respuesta de tu pareja nunca se entrega hasta que ambos completan la actividad.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          4. Uso de datos de Google
        </h2>
        <p>
          Cuando usas «Continuar con Google», solicitamos únicamente acceso básico a tu perfil y
          correo electrónico para crear o autenticar tu cuenta en LazUs. No vendemos, alquilamos ni
          compartimos tus datos de Google con terceros ni los usamos para publicidad.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          5. Conservación y eliminación
        </h2>
        <p>
          Puedes solicitar la eliminación de tu cuenta y de tus datos asociados escribiendo a{' '}
          <a href="mailto:hola@lazus.app" className="text-[var(--brand-magenta)] hover:underline">
            hola@lazus.app
          </a>
          . También puedes revocar el acceso de LazUs en cualquier momento desde la configuración de
          seguridad de tu cuenta de Google.
        </p>
      </section>
    </LegalPageShell>
  )
}

export function TermsOfServicePage() {
  return (
    <LegalPageShell
      title="Condiciones del Servicio"
      subtitle="Reglas de uso de LazUs"
      icon={<FileText className="h-3.5 w-3.5" />}
      updatedAt="diciembre de 2026"
      otherLink={{ to: '/privacy', label: 'Ver Política de Privacidad' }}
    >
      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          1. Aceptación y uso previsto
        </h2>
        <p>
          Al crear una cuenta o utilizar LazUs (<code>https://lazus.app</code>), aceptas estas
          Condiciones del Servicio. LazUs está pensada para uso personal y privado entre dos
          personas vinculadas de mutuo acuerdo.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          2. Tu cuenta y tu contenido
        </h2>
        <p>
          Conservas la propiedad de todo el contenido que subas o escribas en LazUs (textos, fotos,
          audios y dibujos). Nos otorgas únicamente el permiso técnico necesario para almacenarlo,
          procesarlo y mostrarlo de forma privada a ti y a tu pareja vinculada.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          3. Uso responsable
        </h2>
        <p>
          Te comprometes a no utilizar el servicio para subir contenido ilegal, infringir derechos
          de terceros, intentar acceder a datos de otras parejas o abusar de la infraestructura
          mediante automatizaciones no autorizadas. Podemos aplicar límites razonables de uso para
          proteger la estabilidad del servicio.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          4. Disponibilidad y cambios
        </h2>
        <p>
          LazUs se ofrece «tal cual» y puede actualizarse o mejorarse periódicamente. Haremos
          esfuerzos razonables por mantener la continuidad del servicio y proteger tus recuerdos,
          sin garantizar disponibilidad ininterrumpida en todo momento.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
          5. Contacto
        </h2>
        <p>
          Si tienes dudas sobre estas condiciones, escríbenos a{' '}
          <a href="mailto:hola@lazus.app" className="text-[var(--brand-magenta)] hover:underline">
            hola@lazus.app
          </a>
          .
        </p>
      </section>
    </LegalPageShell>
  )
}
