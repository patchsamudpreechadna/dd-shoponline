export const storeSettingKeys = [
  "isStoreOpen", "isCodEnabled", "isChargeShippingEnabled", "isAlcoholEnabled",
  "isLegalAlcoholHoliday", "isShopLocationEnabled", "shopLat", "shopLng",
  "disabledRounds", "specialUnlockUntil",
];

const productKeys = ["id", "name", "category", "description", "price", "unitType", "unitLabel", "imageUrl", "isReturnable", "isOutOfStock", "isAlcohol"];
const categoryKeys = ["id", "name", "group", "isAlcohol"];
const promotionKeys = ["id", "title", "description", "badge", "createdAt"];

function pick(item, keys) {
  if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("Invalid catalog record");
  return Object.fromEntries(keys.map(key => [key, item[key]]));
}

export function storeSnapshot(state) {
  return {
    categories: state.categories.map(item => pick(item, categoryKeys)),
    products: state.products.map(item => pick(item, productKeys)),
    promotions: state.promotions.map(item => pick(item, promotionKeys)),
    shopSettings: pick(state.shopSettings, storeSettingKeys),
  };
}

const text = (value, max) => typeof value === "string" && value.length <= max;
const identifier = value => text(value, 80) && /^[\w-]+$/.test(value);
const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const isBoolean = value => typeof value === "boolean";
const validRounds = new Set(["06:30", "08:30", "10:30", "12:30", "14:30", "16:30", "18:30", "20:30", "รอบพิเศษ"]);

export function safeStoreImage(value) {
  if (!text(value, 900_000)) return "";
  if (/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[\w+/=]+$/i.test(value)) return value;
  if (/^data:image\/svg\+xml;utf8,%3Csvg[A-Za-z0-9_.!~*'()%+-]*$/i.test(value)) return value;
  try {
    return new URL(value).protocol === "https:" ? value : "";
  } catch {
    return "";
  }
}

export function validateCatalog(value) {
  if (![value?.categories, value?.products, value?.promotions].every(list => Array.isArray(list) && list.length <= 1000)) {
    throw new TypeError("Invalid catalog lists");
  }
  const catalog = storeSnapshot(value);
  const { categories, products, promotions, shopSettings } = catalog;
  const uniqueIds = list => list.every(item => identifier(item.id)) && new Set(list.map(item => item.id)).size === list.length;
  const valid = [categories, products, promotions].every(uniqueIds) &&
    categories.every(item => text(item.name, 160) && item.name.trim() && text(item.group, 160) && isBoolean(item.isAlcohol)) &&
    products.every(item => text(item.name, 200) && item.name.trim() && text(item.category, 160) && text(item.description, 5000) &&
      bounded(item.price, 0, 1e8) && ["ชิ้น", "กิโลกรัม"].includes(item.unitType) && text(item.unitLabel, 100) &&
      [item.isReturnable, item.isOutOfStock, item.isAlcohol].every(isBoolean) && (item.imageUrl === "" || safeStoreImage(item.imageUrl))) &&
    promotions.every(item => text(item.title, 300) && text(item.description, 5000) && text(item.badge, 100) && text(item.createdAt, 100)) &&
    storeSettingKeys.slice(0, 6).every(key => isBoolean(shopSettings[key])) &&
    bounded(shopSettings.shopLat, -90, 90) && bounded(shopSettings.shopLng, -180, 180) &&
    Array.isArray(shopSettings.disabledRounds) && shopSettings.disabledRounds.length <= validRounds.size &&
    shopSettings.disabledRounds.every(round => validRounds.has(round)) &&
    (shopSettings.specialUnlockUntil === null || bounded(shopSettings.specialUnlockUntil, 0, 8.64e15));
  if (!valid) throw new TypeError("Invalid catalog fields");
  return catalog;
}
