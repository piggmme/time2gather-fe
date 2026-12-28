export async function readImage (file: File) {
  if (file.size > 8000000 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error()
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reader.onabort = reject
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
  const check = new Image()
  check.src = source
  await check.decode()
  return source
}
