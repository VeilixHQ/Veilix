import type { Metadata } from 'next'
import { KitMedia } from '@/components/pages/KitMedia'
import { contentMetadata } from '@/lib/content/i18n'
import { KIT_MEDIA, KIT_PATH } from '@/lib/content/kit-media'

export const metadata: Metadata = contentMetadata(KIT_PATH, 'en', KIT_MEDIA.en.meta)

export default function MediaKitPage() {
  return <KitMedia lang="en" />
}
