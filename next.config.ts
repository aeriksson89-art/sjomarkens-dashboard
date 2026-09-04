import type { NextConfig } from 'next'

const config: NextConfig = {
  reactStrictMode: true,
  // Länkar till butiker, enheter och arbetsordrar byggs ur data. Typade
  // routes gör en felstavad väg till ett byggfel i stället för en 404.
  typedRoutes: true,
}

export default config
