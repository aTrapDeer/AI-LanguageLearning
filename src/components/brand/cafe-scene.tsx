import { cn } from "@/lib/utils";
import styles from "./cafe-scene.module.css";

/**
 * The café table. The cup fills as `fill` goes from 0 to 3; `served` rights the pot and adds steam.
 * Each new value of `pours` plays one splash.
 */
export function CafeScene({ fill = 0, served = false, pours = 0, className }: { fill?: number; served?: boolean; pours?: number; className?: string }) {
  return (
    <figure className={cn(styles.cafe, served && styles.served, className)} data-fill={Math.min(fill, 3)} data-pouring={pours > 0 || undefined}>
      <svg viewBox="0 0 586 344" aria-hidden className="h-auto w-full">
      <g transform="translate(0 8)">
      <g transform="matrix(1 -.13 .53 .32 204 258)">
      <path fill="#fff8e7" d="M0 0H259V226H0Z"/>
      <path stroke="#ff8451" opacity=".5" strokeWidth="22" d="M20 0v226M64 0v226M108 0v226M152 0v226M196 0v226M240 0v226"/>
      <path stroke="#ff8451" opacity=".5" strokeWidth="22" d="M0 25h259M0 69h259M0 113h259M0 157h259M0 201h259"/>
      </g>
      <g transform="translate(211 118)">
      <g className={styles.pot}>
      <path fill="#31245f" d="M146 2h52q16 0 14 18l-12 76q-2 11-13 9l-7-1 7-70q1-10-11-10h-30Z"/>
      <path fill="#5f50ad" d="M149 2h49q16 0 14 18l-12 76q-2 9-10 9l12-83q1-11-9-11h-44Z"/>
      <path fill="#8975dd" d="m0 0 44 5 23 78-45-53Z"/>
      <path fill="#fff8e7" d="m0 0 54 1-1 32Z"/>
      <path fill="#6652be" d="M32 0h133l-17 86H51Z"/>
      <path fill="#9988ef" d="M32 0h106l-11 86H51Z"/>
      <path fill="#d2c6ff" d="M32 0h54l1 86H51Z"/>
      <path fill="#fff9ef" d="M65 0h21l1 86H76Z"/>
      <path fill="#47368d" d="M48 82h103v13H48Z"/>
      <path fill="#f98212" d="M50 84h98v6H50Z"/>
      <path fill="#6350b4" d="M50 95h98l21 70-6 10H36l-6-10Z"/>
      <path fill="#b4a1fd" d="M50 95h76l11 70H30Z"/>
      <path fill="#eee8ff" d="M50 95h39l-5 70H30Z"/>
      <path fill="#9081df" d="m50 95 11 0-15 70H30Z"/>
      <path fill="#453583" d="M30 165h139l-6 10H36Z"/>
      <circle cx="68" cy="112" r="7" fill="#f98212"/><circle cx="67" cy="111" r="3.5" fill="#ffc94c"/>
      <path fill="#412f80" d="M93-14 81-36q-2-6 5-6h30q7 0 5 6l-11 22Z"/>
      <path fill="#7058ca" d="M101-20 32-4v8h133v-8Z"/>
      <path fill="#eee6ff" d="M101-20 32-4h53Z"/>
      <path fill="#b09bf6" d="M101-20 85-4h54Z"/>
      </g>
      </g>
      <path fill="#d35022" d="M11 262h336c-18 65-319 65-336 0Z"/>
      <ellipse fill="#f98212" cx="179" cy="261" rx="168" ry="36"/>
      <ellipse fill="none" stroke="#ffe5a4" strokeWidth="5" cx="179" cy="260" rx="148" ry="27"/>
      <ellipse fill="#c34a23" cx="179" cy="260" rx="110" ry="21"/>
      <path fill="none" stroke="#5744aa" strokeWidth="20" d="M92 201c-48-62-115 25 22 40"/>
      <path fill="none" stroke="#aa93ff" strokeWidth="7" strokeLinecap="round" d="M75 181c-34-20-73 15-19 44"/>
      <path fill="#3e3281" d="M129 248h107v18q-53 16-107 0Z"/>
      <path fill="#5f50ad" d="M78 174h210q-1 95-106 95T78 174Z"/>
      <path fill="#816cdb" d="M78 174h170q0 82-85 93-85-8-85-93Z"/>
      <path fill="#b5a0fe" d="M78 174h32q0 63 39 90-68-16-71-90Z"/>
      <g transform="translate(175 232) scale(1 .94)" fill="#fffaec">
      <ellipse rx="12" ry="31"/><ellipse rx="31" ry="12"/>
      <ellipse rx="12" ry="31" transform="rotate(45)"/><ellipse rx="12" ry="31" transform="rotate(-45)"/>
      <circle r="12" fill="#ff9925"/>
      </g>
      <ellipse cx="183" cy="174" rx="105" ry="26" fill="#fff9ed"/>
      <ellipse cx="183" cy="174" rx="94" ry="20" fill="#ccbbff"/>
      <ellipse cx="183" cy="180" rx="77" ry="14" fill="#ece6ff"/>
      <g className={styles.coffee}>
      <ellipse cx="183" cy="174" rx="94" ry="20" fill="#c76825"/>
      <ellipse cx="183" cy="175" rx="85" ry="17" fill="#592439"/>
      <path fill="#fda648" d="M112 175c2-13 89-19 128-7-49-5-101-2-128 7Z"/>
      <path fill="none" stroke="#ffda8b" strokeWidth="3" d="M133 182q32 10 99-1"/>
      </g>
      <g key={pours} className={styles.pour}>
      <path fill="#572439" d="M212 114c-11 4-14 10-14 22v42h9v-42q0-10 12-13Z"/>
      <ellipse fill="#6a2825" cx="202" cy="178" rx="17" ry="5"/>
      <path fill="none" stroke="#f7aa4d" strokeWidth="3" strokeLinecap="round" d="M201 136v23m-15 18q-9 3 5 5m27-6q9 3 1 5"/>
      <path fill="#78331b" d="M186 157q-13-11-13 0t19 10ZM218 162q1-17 11-12 9 9-11 12Z"/>
      </g>
      <g className={styles.steam} stroke="#fffcf1" strokeWidth="10" fill="none" strokeLinecap="round">
      <path d="M139 123c-23-28 25-43 0-69M184 117c-30-30 33-49 2-89M229 122c-21-22 21-36 4-58"/>
      </g>
      <path fill="#ac421b" d="M293 309c11-89 69-120 128-121 66-1 129 52 131 114q0 17-17 10c-77-45-146-44-226 5q-17 8-16-8Z"/>
      <path fill="#f98212" d="M292 307q5-42 38-61l14 35-45 32q-8 4-7-6Zm260-10q-12-44-51-57l-11 34 54 32q11 2 8-9Z"/>
      <path fill="#cf521a" d="M320 286c-17-53 45-84 64-71l-4 62-39 23q-13 2-21-14Zm203 0c22-40-36-93-65-77l10 72 35 12q12 5 20-7Z"/>
      <path fill="#ff9e27" d="M336 289q-42-50 34-79l8 53Zm170-4q49-42-45-83l1 56Z"/>
      <path fill="#df6014" d="M350 276c-28-48 12-96 61-82l17 68-51 23q-17 5-27-9Zm135-3c30-46-7-98-55-80l-10 70 46 18q9 3 19-8Z"/>
      <path fill="#ffab2d" d="M364 275q-59-86 38-82l14 65Zm104-2q66-79-35-84l-4 64Z"/>
      <path fill="#d35212" d="M370 215c-13-47 94-55 99-7l-16 65q-3 10-15 8l-39 1q-9 1-13-11Z"/>
      <path fill="#f98212" d="M369 207c-8-46 99-48 99-3l-16 58q-27 10-65 4Z"/>
      <path fill="#ffb239" d="M369 207c-8-46 99-48 99-3l-10 28q-32 14-79 5Z"/>
      <path fill="#ffda79" d="M369 207c-8-46 99-48 99-3l-2 6q-42-20-94 5Zm-30 30q0-26 28-40l1 12Zm154-4q-2-22-28-36l-6-12q42 6 34 48Z"/>
      <path fill="none" stroke="#ffefb1" strokeLinecap="round" strokeWidth="7" d="M382 199q13-15 44-13m13 2 6 2m-95 30 11-13m132 13 12 12m-183 28 4-10"/>
      <path fill="#e56215" d="M385 225q42-5 60-15-30 2-60 15Zm11 25q35 5 57-10-31 8-57 10Zm-47-12 23 25q-19-8-23-25Zm130 4q-2 14-17 23Z"/>
      <path fill="#db5e14" d="m261 313 8-9 6 10Zm-24-3 5 8-10-1Zm236-9 13 6-11 5Zm-20 12 8 2-7 7Z"/>
      </g>
      </svg>
    </figure>
  );
}
