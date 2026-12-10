const swatches = [
  ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31', '#f5b800', '#6ab43e', '#28bfa4', '#e6485d'],
  ['#f2f2f2', '#7f7f7f', '#d0cece', '#d6dce5', '#d9e1f2', '#fce4d6', '#fff2cc', '#e2efda', '#d6f5ef', '#fadce0'],
  ['#d9d9d9', '#595959', '#aeaaaa', '#acb9ca', '#b4c6e7', '#f8cbad', '#ffe699', '#c6e0b4', '#a6eae0', '#f5b7c0'],
  ['#bfbfbf', '#3f3f3f', '#757171', '#8497b0', '#8ea9db', '#f4b084', '#ffd966', '#a9d08e', '#7aded0', '#ef929f'],
  ['#a6a6a6', '#262626', '#3b3838', '#333f50', '#2f5597', '#c65911', '#bf9000', '#548235', '#1d8e7a', '#c41e3a'],
  ['#808080', '#0d0d0d', '#181717', '#222a35', '#203764', '#833c0c', '#806000', '#375623', '#145f52', '#851424'],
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
