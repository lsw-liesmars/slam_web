const swatches = [
  ['#a7d5ff', '#9be8ba', '#ffed98', '#ffcf9d', '#ffaaa7', '#ecc1fc', '#fffdf5', '#bcc5d1'],
  ['#6bb5fa', '#63d99d', '#ffe05b', '#ffac65', '#fa777f', '#d58fea', '#e4e0d5', '#8793a5'],
  ['#2a89ea', '#23bf84', '#efc337', '#fc8639', '#ee485e', '#b45ed5', '#bfb8a8', '#5c6677'],
  ['#245ab0', '#339869', '#c99b20', '#c95224', '#b72f55', '#8645ab', '#877d70', '#394355'],
  ['#203a79', '#1e694c', '#856510', '#8d381e', '#7a2144', '#553279', '#544941', '#1a202d'],
].flat()
export const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

export function ColorPalette({ value, fallback, onChange }: {
  value: string; fallback: string; onChange: (color: string) => void
}) {
  return (
    <>
      <div className="color-palette" role="group" aria-label="预设颜色">
        {swatches.map((color) => (
          <button className="swatch" key={color} type="button" aria-label={color} title={color}
            style={{ backgroundColor: color }} aria-pressed={value.toLowerCase() === color}
            onClick={() => onChange(color)} />
        ))}
      </div>
      <div className="custom-color">
        <label className="custom-color-label">
          <input type="color" value={isHex(value) ? value : fallback}
            onChange={(event) => onChange(event.currentTarget.value)} />
          自定义
        </label>
        <input className="compact-control hex-input" aria-label="十六进制颜色" type="text"
          value={value} onChange={(event) => onChange(event.currentTarget.value)}
          autoComplete="off" spellCheck={false} maxLength={7} />
      </div>
    </>
  )
}
