// A compact vector cover for an event without a supplied or generated poster.
export default function StageArt () {
  return (
    <svg viewBox='0 0 680 580' aria-hidden='true' fill='none'>
      <g transform='translate(340 290) rotate(-31)'>
        <ellipse rx='362' ry='150' stroke='currentColor' strokeDasharray='4 6' />
        <circle cx='-354' cy='32' r='8' fill='currentColor' />
        <circle cx='0' cy='0' r='228' fill='var(--accent)' />
        {Array.from({ length: 39 }, (_, i) => {
          const y = (i - 19) * 11.65
          const radius = Math.sqrt(228 ** 2 - y ** 2)
          return <ellipse key={i} cy={y * 0.76} rx={radius} ry={radius * 0.65} stroke='var(--tone)' strokeWidth='2.7' />
        })}
        <ellipse rx='359' ry='52' stroke='currentColor' strokeWidth='1.6' transform='rotate(12)' />
        <path d='M-359 0A359 52 0 0 0 359 0' stroke='var(--tone)' strokeWidth='4' transform='rotate(12)' />
        <circle cx='282' cy='-90' r='49' fill='#ff5a2a' />
        <circle cx='-232' cy='112' r='23' fill='currentColor' />
      </g>
    </svg>
  )
}
