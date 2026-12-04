/** Category-matched editorial food photography for restaurant and menu cards.
 * Photos are illustrative category imagery, not claims about a specific restaurant's dishes.
 */
const photo = (id: string, width = 1000) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=85`

export const FOOD_PHOTOS = {
  bakery: photo('photo-1499636136210-6f4ee915583e'), // cookies
  maharashtrian: photo('photo-1601050690597-df0568f70950'), // Indian savoury snacks
  indianSnacks: photo('photo-1606491956689-2ea866880c84'),
  barbecue: photo('photo-1544025162-d76694265947'),
  breakfast: photo('photo-1533089860892-a7c6f0a88666'),
  continental: photo('photo-1473093295043-cdd812d0e601'),
  sweets: photo('photo-1578985545062-69928b1d9587'), // cake / sweet dessert
  indianSweets: photo('photo-1601303516534-3a5b2f8c2b14'),
  pizza: photo('photo-1565299624946-b28f40a0ae38'),
  burger: photo('photo-1568901346375-23c9450c58cd'),
  indian: photo('photo-1585937421612-70a008356fbe'),
  southIndian: photo('photo-1630383249896-424e482df921'),
  asian: photo('photo-1569718212165-3a8278d5f624'),
  mexican: photo('photo-1551504734-5ee1c4a1479b'),
  salad: photo('photo-1512621776951-a57141f2eefd'),
  coffee: photo('photo-1509440159596-0249088772ff'),
  dessert: photo('photo-1563805042-7684c019e1cb'),
  street: photo('photo-1567188040759-fb8a883dc6d8'),
  fallback: photo('photo-1555939594-58d7cb561ad1'),
}

export function foodPhotoFor(text: string, width = 1000): string {
  const value = text.toLowerCase()
  const selected =
    /cookie|biscuit|bakery|croissant|bread|muffin|pastry/.test(value) ? FOOD_PHOTOS.bakery :
    /maharashtr|misal|vada pav|pav bhaji|sabudana|kanda bhaji|poha|farsan|bhajiya/.test(value) ? FOOD_PHOTOS.maharashtrian :
    /snack|samosa|kachori|pakora|chaat|street food/.test(value) ? FOOD_PHOTOS.indianSnacks :
    /barbecue|bbq|grill|smok|ribs|tandoor|kebab/.test(value) ? FOOD_PHOTOS.barbecue :
    /breakfast|pancake|waffle|omelette|omelet|eggs benedict|toast|brunch/.test(value) ? FOOD_PHOTOS.breakfast :
    /continental|steak|roast|risotto|gratin/.test(value) ? FOOD_PHOTOS.continental :
    /sweet|mithai|gulab jamun|rasmalai|jalebi|ladoo|barfi|dessert|cake|brownie|ice cream|kulfi/.test(value) ? FOOD_PHOTOS.sweets :
    /pizza|italian|pasta|lasagna/.test(value) ? FOOD_PHOTOS.pizza :
    /burger|american|sandwich|fries/.test(value) ? FOOD_PHOTOS.burger :
    /south indian|dosa|idli|uttapam|vada/.test(value) ? FOOD_PHOTOS.southIndian :
    /indian|north indian|mughlai|biryani|curry|paneer|tikka|naan|thali|masala/.test(value) ? FOOD_PHOTOS.indian :
    /chinese|asian|thai|japanese|sushi|noodle|ramen|dumpling/.test(value) ? FOOD_PHOTOS.asian :
    /mexican|taco|burrito/.test(value) ? FOOD_PHOTOS.mexican :
    /salad|healthy|vegan/.test(value) ? FOOD_PHOTOS.salad :
    /cafe|coffee|tea|beverage/.test(value) ? FOOD_PHOTOS.coffee :
    FOOD_PHOTOS.fallback
  return selected.replace(/w=\d+/, `w=${width}`)
}
