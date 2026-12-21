import React from 'react'
import { OfferTypePage, OFFER_TYPES } from '../OfferTypePage'

export default function FixedPricePage({ onBack }) {
  return <OfferTypePage config={OFFER_TYPES.fixed} onBack={onBack} />
}
