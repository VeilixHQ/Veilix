import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/access', '/dashboard', '/settings', '/paiement', '/extension', '/admin', '/confirm', '/action'],
      },
    ],
    sitemap: 'https://veilix.fr/sitemap.xml',
  }
}
