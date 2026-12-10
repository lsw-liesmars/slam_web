const swatches = [
  ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4874cb', '#ee822f', '#f2ba02', '#75bd42', '#30c0b4', '#e54c5e'],
  ['#f2f2f2', '#808080', '#d0cece', '#d6dce5', '#dae3f5', '#fce6d5', '#fff2ca', '#e3f2d9', '#d4f4f2', '#fadbdf'],
  ['#d9d9d9', '#595959', '#afabab', '#adb9ca', '#b6c7ea', '#f8cdac', '#fee695', '#c8e5b3', '#a9e9e4', '#f5b7bf'],
  ['#bfbfbf', '#404040', '#767171', '#8497b0', '#91ace0', '#f5b482', '#fed961', '#acd78e', '#7ddfd7', '#ef949e'],
  ['#a6a6a6', '#262626', '#3b3838', '#333f50', '#2e54a1', '#c65f10', '#b68c02', '#588e32', '#249087', '#c81d31'],
  ['#808080', '#0d0d0d', '#181717', '#222a35', '#1e386b', '#843f0b', '#795d01', '#3b5f21', '#18605a', '#851321'],
].flat()
export const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

export function ColorPalette({ value, fallback, onChange }: {
  value: string; fallback: string; onChange: (color: string) => void
}) {
  return (
    <>
      <div className="color-palette" role="group" aria-label="预设颜色">
        {swatches.map((color, index) => (
          <button className="swatch" key={index} type="button" aria-label={color} title={color}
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
