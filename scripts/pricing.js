// MARS Equipment's Chennai - Shared pricing engine (used by browser AND server so prices can't be tampered with)
export function calculateRentalCost(equip, zone, days, dieselLevel = 'full') {
  const safeDays = Math.min(180, Math.max(1, parseInt(days, 10) || 1));
  let discountPercent = 0;
  let discountNote = 'Standard Daily Rate';

  if (safeDays >= 30) {
    discountPercent = 30;
    discountNote = 'Monthly Long-Term Plan (30% Discount Applied)';
  } else if (safeDays >= 7) {
    discountPercent = 15;
    discountNote = 'Weekly Project Plan (15% Discount Applied)';
  }

  const rawEquipmentCost = equip.dailyRate * safeDays;
  const discountAmount = Math.round(rawEquipmentCost * (discountPercent / 100));
  const netEquipmentCost = rawEquipmentCost - discountAmount;

  const transportCost = zone ? zone.transport : 0;
  const subtotal = netEquipmentCost + transportCost;
  const gst = Math.round(subtotal * 0.18);
  const grandTotal = subtotal + gst;
  const deposit = equip.deposit || 0;
  const advancePayable = grandTotal + deposit;
  const normalizedDiesel = dieselLevel === 'half' ? 'half' : 'full';

  return {
    days: safeDays,
    discountPercent,
    discountNote,
    rawEquipmentCost,
    discountAmount,
    netEquipmentCost,
    operatorIncluded: true,
    dieselLevel: normalizedDiesel,
    dieselLabel: normalizedDiesel === 'half' ? 'Half Tank (50%)' : 'Full Tank (100%)',
    transportCost,
    subtotal,
    gst,
    grandTotal,
    deposit,
    advancePayable
  };
}
