import { motion, useReducedMotion } from 'framer-motion'
import { memo, useId } from 'react'
import type { SilkThemePalette } from '../../lib/silkThemeStore'

export interface LiquidGlassDropletProps {
  /** Paleta activa de LiquidSilkBackground para teñir dinámicamente la gota de cristal. */
  palette: SilkThemePalette
  /** Tamaño CSS cuadrado en píxeles (por defecto 74px). */
  size?: number
  className?: string
}

/**
 * Silueta orgánica tipo gota/burbuja de cristal líquido (inclinada ~35°),
 * inspirada en docs/references/us-page.png.
 */
const DROPLET_PATH =
  'M 68.5 14.5 C 86.5 14.5 96.5 29.5 93.5 47.5 C 90.5 64.5 76.5 76.5 61.5 85.5 C 46.5 94.5 29.5 99.5 19.5 89.5 C 9.5 79.5 13.5 60.5 24.5 45.5 C 35.5 30.5 50.5 14.5 68.5 14.5 Z'

/**
 * Burbuja orgánica de cristal líquido con refracción interna Fresnel, reflejo húmedo
 * especular y destello cáustico sincronizados a la paleta de `silkThemeStore`.
 * Renderizada en SVG vectorial multi-capa (cero contextos WebGL adicionales).
 */
export const LiquidGlassDroplet = memo(function LiquidGlassDroplet({
  palette,
  size = 74,
  className = '',
}: LiquidGlassDropletProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const uid = useId().replace(/:/g, '')

  const ids = {
    clip: `lgd-clip-${uid}`,
    bodyGrad: `lgd-body-${uid}`,
    depthGrad: `lgd-depth-${uid}`,
    silkRibbon: `lgd-ribbon-${uid}`,
    rimGrad: `lgd-rim-${uid}`,
    specMain: `lgd-spec-main-${uid}`,
    caustic: `lgd-caustic-${uid}`,
    shadowBlur: `lgd-shadow-${uid}`,
    softBlur: `lgd-soft-${uid}`,
    specBlur: `lgd-spec-blur-${uid}`,
  }

  return (
    <motion.div
      aria-hidden="true"
      data-testid="liquid-glass-droplet"
      animate={
        shouldReduceMotion
          ? undefined
          : {
              scale: [1, 1.028, 0.992, 1],
              rotate: [0, 1.4, -1.1, 0],
              y: [0, -1.5, 0.5, 0],
            }
      }
      transition={
        shouldReduceMotion
          ? undefined
          : {
              duration: 5.8,
              repeat: Infinity,
              ease: 'easeInOut',
            }
      }
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`.trim()}
    >
      <svg
        viewBox="0 0 112 112"
        width={size}
        height={size}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full overflow-visible"
      >
        <defs>
          <clipPath id={ids.clip}>
            <path d={DROPLET_PATH} />
          </clipPath>

          {/* Sombra de contacto suave teñida con el tono profundo de la seda */}
          <filter id={ids.shadowBlur} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="5.5" />
          </filter>

          {/* Difuminado suave para capas de refracción interna */}
          <filter id={ids.softBlur} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.4" />
          </filter>

          {/* Difuminado ligero para el reflejo húmedo superior */}
          <filter id={ids.specBlur} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="1.35" />
          </filter>

          {/* Cuerpo óptico Fresnel: centro cristalino que gana densidad cromática en el borde */}
          <radialGradient
            id={ids.bodyGrad}
            cx="42%"
            cy="38%"
            r="64%"
            fx="36%"
            fy="32%"
          >
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
            <stop offset="34%" stopColor={palette.brandBlush} stopOpacity="0.42" />
            <stop offset="72%" stopColor={palette.brandPink} stopOpacity="0.62" />
            <stop offset="100%" stopColor={palette.brandMagenta} stopOpacity="0.82" />
          </radialGradient>

          {/* Profundidad interna inferior-derecha para volumen 3D */}
          <radialGradient id={ids.depthGrad} cx="72%" cy="74%" r="58%">
            <stop offset="0%" stopColor={palette.brandMagenta} stopOpacity="0.58" />
            <stop offset="55%" stopColor={palette.brandPink} stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>

          {/* Textura líquida diagonal interna (seda refractada dentro de la burbuja) */}
          <linearGradient id={ids.silkRibbon} x1="18%" y1="78%" x2="86%" y2="18%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.42" />
            <stop offset="42%" stopColor={palette.brandBlush} stopOpacity="0.16" />
            <stop offset="72%" stopColor={palette.brandMagenta} stopOpacity="0.24" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.34" />
          </linearGradient>

          {/* Bisel especular exterior nacarado */}
          <linearGradient id={ids.rimGrad} x1="12%" y1="88%" x2="88%" y2="14%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.55" />
            <stop offset="68%" stopColor="#FFFFFF" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.96" />
          </linearGradient>

          {/* Reflejo húmedo superior izquierdo */}
          <linearGradient id={ids.specMain} x1="16%" y1="18%" x2="82%" y2="82%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          {/* Destello cáustico luminoso en el lóbulo inferior izquierdo */}
          <radialGradient id={ids.caustic} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.62" />
            <stop offset="75%" stopColor={palette.brandBlush} stopOpacity="0.25" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* 1. Sombra flotante suave */}
        <path
          d={DROPLET_PATH}
          transform="translate(2, 7) scale(0.96)"
          fill={palette.brandMagenta}
          fillOpacity="0.28"
          filter={`url(#${ids.shadowBlur})`}
        />

        {/* 2. Cuerpo y refracciones internas recortadas a la silueta */}
        <g clipPath={`url(#${ids.clip})`}>
          {/* Base de cristal Fresnel */}
          <path d={DROPLET_PATH} fill={`url(#${ids.bodyGrad})`} />

          {/* Volumen interno inferior derecho */}
          <path d={DROPLET_PATH} fill={`url(#${ids.depthGrad})`} />

          {/* Onda líquida interna (textura refractada) */}
          <path
            d="M 14 78 C 30 62 46 68 62 50 C 76 34 86 24 98 28 L 98 64 C 82 78 58 94 24 98 Z"
            fill={`url(#${ids.silkRibbon})`}
            filter={`url(#${ids.softBlur})`}
          />

          {/* Núcleo translúcido interno (efecto lupa) */}
          <ellipse
            cx="58"
            cy="52"
            rx="24"
            ry="18"
            transform="rotate(-34 58 52)"
            fill="#FFFFFF"
            fillOpacity="0.14"
            filter={`url(#${ids.softBlur})`}
          />

          {/* Borde interno grueso (refracción de espesor de vidrio) */}
          <path
            d={DROPLET_PATH}
            stroke="#FFFFFF"
            strokeOpacity="0.48"
            strokeWidth="5.2"
            filter={`url(#${ids.specBlur})`}
          />

          {/* Reflejo húmedo curvo principal (arco superior izquierdo) */}
          <path
            d="M 33 48 C 40 34 54 22 69 21 C 61 28 49 41 42 54 C 38 61 31 61 30 56 C 29.5 53 31 50.5 33 48 Z"
            fill={`url(#${ids.specMain})`}
            filter={`url(#${ids.specBlur})`}
          />

          {/* Micro-brillo nítido encima del reflejo húmedo */}
          <path
            d="M 41 37 C 46.5 30 54.5 24.5 62 23.5 C 56 28 48.5 34.5 44 41.5 C 42 44.5 38.5 40.5 41 37 Z"
            fill="#FFFFFF"
            fillOpacity="0.88"
          />

          {/* Reflejo secundario sutil en el borde derecho */}
          <path
            d="M 86 35 C 89.5 44 86 58 76 68 C 82 57 84.5 45 83.5 37 C 83.2 34.5 85 33 86 35 Z"
            fill="#FFFFFF"
            fillOpacity="0.45"
            filter={`url(#${ids.specBlur})`}
          />

          {/* Destello cáustico luminoso en el borde inferior izquierdo */}
          <circle cx="29" cy="86" r="16" fill={`url(#${ids.caustic})`} />
          <ellipse
            cx="28"
            cy="86"
            rx="9"
            ry="4.5"
            transform="rotate(24 28 86)"
            fill="#FFFFFF"
            fillOpacity="0.9"
            filter={`url(#${ids.specBlur})`}
          />
        </g>

        {/* 3. Contorno exterior especular fino */}
        <path
          d={DROPLET_PATH}
          stroke={`url(#${ids.rimGrad})`}
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
      </svg>
    </motion.div>
  )
})
