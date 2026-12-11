import { supabase } from './supabaseClient.js';

function readQuantity(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  const raw = entry.quantity ?? entry.variation_quantity ?? entry.stock ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Returns the net increase in total produced units between previous and next variation lists.
 */
export function getProducedUnitIncrease(previousVariations = [], nextVariations = []) {
  const prevTotal = Array.isArray(previousVariations)
    ? previousVariations.reduce((sum, item) => sum + readQuantity(item), 0)
    : 0;
  const nextTotal = Array.isArray(nextVariations)
    ? nextVariations.reduce((sum, item) => sum + readQuantity(item), 0)
    : 0;
  return Math.max(0, nextTotal - prevTotal);
}

/**
 * Persists finished goods via the provided sync callback and deducts consumed
 * raw materials from Supabase when new units were produced.
 */
export async function saveProducedStock(productId, producedUnits, syncFinishedGoodsFn, materialRequirements = []) {
  const savedFinishedGoods = await syncFinishedGoodsFn();

  const units = Number(producedUnits);
  if (!Number.isFinite(units) || units <= 0 || !Array.isArray(materialRequirements) || materialRequirements.length === 0) {
    return savedFinishedGoods;
  }

  for (const req of materialRequirements) {
    const materialId = req?.material_id;
    const qtyPerUnit = Number(req?.quantity_required ?? req?.quantity ?? 0);
    if (materialId == null || !Number.isFinite(qtyPerUnit) || qtyPerUnit <= 0) continue;

    const { data: material, error: fetchError } = await supabase
      .from('raw_materials')
      .select('id,variation_quantity')
      .eq('id', materialId)
      .maybeSingle();

    if (fetchError || !material) continue;

    const currentQty = Number(material.variation_quantity ?? 0);
    const nextQty = Math.max(0, currentQty - units * qtyPerUnit);

    const { error: updateError } = await supabase
      .from('raw_materials')
      .update({ variation_quantity: nextQty })
      .eq('id', material.id);

    if (updateError) {
      console.warn('Could not deduct raw material stock for material_id=' + material.id, updateError);
    }
  }

  return savedFinishedGoods;
}
