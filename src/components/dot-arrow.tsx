// A ↗ drawn on a 5×5 dot grid, to match the dot-matrix display type.
const ON = [
  [2, 0], [3, 0], [4, 0],
  [3, 1], [4, 1],
  [2, 2], [4, 2],
  [1, 3],
  [0, 4],
];

export function DotArrow({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      fill="currentColor"
      aria-hidden="true"
      className={className}
      style={{ display: "inline-block", verticalAlign: "-0.1em" }}
    >
      {ON.map(([x, y]) => (
        <circle key={`${x}${y}`} cx={x * 2 + 1} cy={y * 2 + 1} r={0.8} />
      ))}
    </svg>
  );
}
