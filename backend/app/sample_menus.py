"""Illustrative menus for imported restaurants.

The Zomato dataset has no menus. To make delivery-enabled restaurants orderable in a demo, we generate a small
menu from the restaurant's cuisines, priced relative to its *average cost for two* so prices are plausible in
every currency. These menus are NOT the restaurant's real menu: restaurants are flagged `menu_is_sample`, the UI
says so, and `ALLOW_SAMPLE_MENU_ORDERS=0` blocks ordering from them for a real launch.
"""
import random

# (category, dish, description, price weight relative to one person's typical spend, vegetarian)
Dish = tuple[str, str, str, float, bool]

LIB: dict[str, list[Dish]] = {
    "North Indian": [
        ("Starters", "Paneer Tikka", "Charred cottage cheese with mint chutney", 0.5, True),
        ("Mains", "Dal Makhani", "Slow-cooked black lentils in butter", 0.7, True),
        ("Mains", "Butter Chicken", "Chicken in creamy tomato gravy", 1.1, False),
        ("Mains", "Paneer Butter Masala", "Cottage cheese in rich tomato gravy", 0.9, True),
        ("Breads", "Butter Naan", "Tandoor-baked soft bread", 0.2, True),
    ],
    "Mughlai": [
        ("Starters", "Seekh Kebab", "Minced lamb skewers from the tandoor", 0.6, False),
        ("Mains", "Chicken Korma", "Chicken in a mild cashew-yogurt gravy", 1.0, False),
        ("Mains", "Mutton Rogan Josh", "Slow-cooked lamb curry", 1.2, False),
        ("Breads", "Rumali Roti", "Thin handkerchief bread", 0.15, True),
    ],
    "Chinese": [
        ("Starters", "Veg Spring Rolls", "Crispy rolls with sweet chilli dip", 0.4, True),
        ("Starters", "Chilli Chicken", "Wok-tossed chicken in spicy sauce", 0.7, False),
        ("Mains", "Veg Hakka Noodles", "Stir-fried noodles with vegetables", 0.65, True),
        ("Mains", "Chicken Fried Rice", "Wok-fried rice with chicken and egg", 0.75, False),
        ("Soups", "Hot & Sour Soup", "Peppery tangy soup", 0.35, True),
    ],
    "Fast Food": [
        ("Mains", "Classic Veg Burger", "Crispy patty with fresh veggies", 0.5, True),
        ("Mains", "Chicken Burger", "Crispy chicken fillet burger", 0.65, False),
        ("Sides", "French Fries", "Golden salted fries", 0.3, True),
        ("Sides", "Onion Rings", "Crisp battered onion rings", 0.35, True),
    ],
    "Italian": [
        ("Starters", "Garlic Bread", "Toasted bread with garlic butter", 0.3, True),
        ("Mains", "Penne Arrabbiata", "Penne in spicy tomato sauce", 0.8, True),
        ("Mains", "Spaghetti Carbonara", "Creamy pasta with bacon", 1.0, False),
        ("Mains", "Margherita Pizza", "Tomato, mozzarella and basil", 0.85, True),
    ],
    "Pizza": [
        ("Mains", "Margherita Pizza", "Tomato, mozzarella and basil", 0.8, True),
        ("Mains", "Farmhouse Pizza", "Loaded with vegetables", 0.95, True),
        ("Mains", "Pepperoni Pizza", "Pepperoni and mozzarella", 1.1, False),
        ("Sides", "Garlic Breadsticks", "Warm breadsticks with dip", 0.3, True),
    ],
    "Burger": [
        ("Mains", "Cheeseburger", "Beef-style patty with cheese", 0.7, False),
        ("Mains", "Veggie Burger", "Crispy vegetable patty", 0.55, True),
        ("Sides", "Loaded Fries", "Fries with cheese and toppings", 0.45, True),
    ],
    "Bakery": [
        ("Bakery", "Butter Croissant", "Flaky, freshly baked", 0.3, True),
        ("Bakery", "Chocolate Pastry", "Rich chocolate pastry", 0.35, True),
        ("Bakery", "Blueberry Muffin", "Soft muffin with blueberries", 0.3, True),
        ("Bakery", "Sourdough Loaf", "Slow-fermented bread", 0.5, True),
    ],
    "Cafe": [
        ("Coffee", "Cappuccino", "Espresso with steamed milk", 0.3, True),
        ("Coffee", "Cold Coffee", "Chilled coffee with ice cream", 0.35, True),
        ("Snacks", "Grilled Veg Sandwich", "Toasted sandwich with fresh veggies", 0.5, True),
        ("Snacks", "Chicken Sandwich", "Grilled chicken sandwich", 0.65, False),
    ],
    "Continental": [
        ("Starters", "Cream of Mushroom Soup", "Velvety mushroom soup", 0.4, True),
        ("Mains", "Grilled Chicken with Herbs", "Served with mash and vegetables", 1.2, False),
        ("Mains", "Veg Au Gratin", "Baked vegetables in cheese sauce", 0.9, True),
    ],
    "Desserts": [
        ("Desserts", "Chocolate Brownie", "Warm fudgy brownie", 0.4, True),
        ("Desserts", "New York Cheesecake", "Creamy baked cheesecake", 0.5, True),
        ("Desserts", "Tiramisu", "Coffee-soaked layered dessert", 0.5, True),
    ],
    "Ice Cream": [
        ("Desserts", "Vanilla Scoop", "Classic vanilla ice cream", 0.2, True),
        ("Desserts", "Chocolate Sundae", "Ice cream, fudge and nuts", 0.45, True),
        ("Desserts", "Mango Kulfi", "Traditional frozen dessert", 0.3, True),
    ],
    "South Indian": [
        ("Breakfast", "Masala Dosa", "Crisp crepe with spiced potato", 0.4, True),
        ("Breakfast", "Idli Sambar", "Steamed rice cakes with sambar", 0.3, True),
        ("Mains", "Medu Vada", "Lentil doughnuts with chutney", 0.3, True),
        ("Beverages", "Filter Coffee", "South Indian filter coffee", 0.15, True),
    ],
    "Street Food": [
        ("Chaat", "Pani Puri", "Crisp puris with spiced water", 0.25, True),
        ("Chaat", "Sev Puri", "Crisp puris with chutneys and sev", 0.3, True),
        ("Snacks", "Vada Pav", "Spiced potato fritter in a bun", 0.2, True),
    ],
    "Mithai": [
        ("Sweets", "Gulab Jamun (4 pcs)", "Milk dumplings in sugar syrup", 0.35, True),
        ("Sweets", "Kaju Katli (250g)", "Cashew fudge", 0.8, True),
        ("Sweets", "Rasmalai (2 pcs)", "Cottage cheese in sweet milk", 0.4, True),
    ],
    "Biryani": [
        ("Mains", "Chicken Biryani", "Fragrant rice with spiced chicken", 1.0, False),
        ("Mains", "Veg Biryani", "Fragrant rice with vegetables", 0.8, True),
        ("Sides", "Raita", "Spiced yogurt", 0.15, True),
    ],
    "American": [
        ("Mains", "Classic Cheeseburger", "Beef patty, cheese, pickles", 0.85, False),
        ("Mains", "BBQ Chicken Wings", "Smoky glazed wings", 0.9, False),
        ("Sides", "Mac & Cheese", "Baked macaroni in cheese sauce", 0.6, True),
    ],
    "Asian": [
        ("Starters", "Vegetable Dumplings", "Steamed dumplings with dipping sauce", 0.5, True),
        ("Mains", "Pad Thai", "Stir-fried rice noodles", 0.85, True),
        ("Mains", "Chicken Teriyaki Bowl", "Rice bowl with teriyaki chicken", 0.95, False),
    ],
    "Thai": [
        ("Mains", "Green Curry with Rice", "Coconut curry with Thai basil", 0.95, False),
        ("Mains", "Veg Pad Thai", "Stir-fried rice noodles with tofu", 0.8, True),
        ("Starters", "Tom Yum Soup", "Hot and sour Thai soup", 0.5, False),
    ],
    "Japanese": [
        ("Mains", "Chicken Katsu Curry", "Crumbed chicken with Japanese curry", 1.0, False),
        ("Starters", "Edamame", "Steamed salted soybeans", 0.3, True),
        ("Sushi", "Veg Maki Roll", "Cucumber and avocado roll", 0.6, True),
    ],
    "Sushi": [
        ("Sushi", "California Roll", "Crab, avocado and cucumber", 0.8, False),
        ("Sushi", "Salmon Nigiri (2 pcs)", "Fresh salmon over rice", 0.8, False),
        ("Sushi", "Avocado Roll", "Avocado maki", 0.6, True),
    ],
    "Mexican": [
        ("Mains", "Veg Burrito", "Beans, rice and salsa wrap", 0.8, True),
        ("Mains", "Chicken Tacos", "Three soft tacos", 0.85, False),
        ("Starters", "Nachos with Salsa", "Crisp tortilla chips with dips", 0.5, True),
    ],
    "Seafood": [
        ("Mains", "Grilled Fish", "Catch of the day with lemon butter", 1.3, False),
        ("Starters", "Garlic Prawns", "Sautéed prawns in garlic butter", 1.1, False),
    ],
    "Healthy Food": [
        ("Salads", "Quinoa Power Bowl", "Quinoa, roasted veg and hummus", 0.9, True),
        ("Salads", "Greek Salad", "Cucumber, tomato, olives and feta", 0.7, True),
        ("Beverages", "Fresh Green Juice", "Cold-pressed greens", 0.35, True),
    ],
    "Salad": [
        ("Salads", "Caesar Salad", "Romaine, parmesan, croutons", 0.7, True),
        ("Salads", "Garden Salad", "Seasonal vegetables", 0.5, True),
    ],
    "European": [
        ("Mains", "Herb Roasted Chicken", "With seasonal vegetables", 1.2, False),
        ("Mains", "Mushroom Risotto", "Creamy arborio rice", 0.95, True),
    ],
    "Mediterranean": [
        ("Mains", "Falafel Plate", "With hummus, salad and pita", 0.8, True),
        ("Mains", "Chicken Shawarma Plate", "With garlic sauce and pita", 0.95, False),
        ("Starters", "Hummus with Pita", "Chickpea dip", 0.4, True),
    ],
    "Lebanese": [
        ("Mains", "Chicken Shawarma Wrap", "Garlic sauce, pickles", 0.7, False),
        ("Starters", "Hummus with Pita", "Chickpea dip", 0.4, True),
        ("Starters", "Falafel (6 pcs)", "Crisp chickpea fritters", 0.45, True),
    ],
    "Sandwich": [
        ("Mains", "Club Sandwich", "Triple-decker with fries", 0.8, False),
        ("Mains", "Grilled Cheese Sandwich", "Melted cheese on toast", 0.5, True),
    ],
    "Steak": [
        ("Mains", "Grilled Sirloin Steak", "With pepper sauce and fries", 1.6, False),
        ("Sides", "Mashed Potatoes", "Creamy butter mash", 0.3, True),
    ],
    "BBQ": [
        ("Mains", "BBQ Chicken Platter", "Smoky grilled chicken", 1.2, False),
        ("Mains", "Grilled Paneer Platter", "Marinated and grilled cottage cheese", 1.0, True),
    ],
    "Breakfast": [
        ("Breakfast", "Pancake Stack", "With maple syrup", 0.6, True),
        ("Breakfast", "Masala Omelette", "Spiced three-egg omelette", 0.5, False),
    ],
    "Tea": [
        ("Beverages", "Masala Chai", "Spiced milk tea", 0.15, True),
        ("Beverages", "Iced Lemon Tea", "Chilled tea with lemon", 0.2, True),
    ],
    "Beverages": [
        ("Beverages", "Fresh Lime Soda", "Sweet or salted", 0.2, True),
        ("Beverages", "Mango Smoothie", "Fresh mango blended with yogurt", 0.35, True),
    ],
    "Finger Food": [
        ("Starters", "Crispy Corn", "Seasoned crispy sweet corn", 0.45, True),
        ("Starters", "Chicken Wings", "Tossed in house sauce", 0.7, False),
    ],
    "Bar Food": [
        ("Starters", "Peri Peri Fries", "Spicy seasoned fries", 0.4, True),
        ("Starters", "Chicken Nuggets", "Crumbed chicken bites", 0.55, False),
    ],
    "French": [
        ("Mains", "Coq au Vin", "Braised chicken in red wine", 1.4, False),
        ("Desserts", "Crème Brûlée", "Classic vanilla custard", 0.5, True),
    ],
    "Tibetan": [
        ("Mains", "Veg Momos (8 pcs)", "Steamed dumplings with chilli chutney", 0.45, True),
        ("Mains", "Chicken Thukpa", "Hearty noodle soup", 0.65, False),
    ],
}

# Many dataset cuisines are close cousins of the ones above.
ALIASES = {"Indian": "North Indian", "Pizza ": "Pizza", "Healthy": "Healthy Food", "Coffee": "Cafe"}

GENERIC_MAINS: list[Dish] = [
    ("Mains", "Chef's Special", "Today's signature dish", 1.0, False),
    ("Mains", "Vegetable Plate", "Seasonal vegetables, prepared fresh", 0.8, True),
]
GENERIC_EXTRAS: list[Dish] = [
    ("Beverages", "Fresh Lime Soda", "Sweet or salted", 0.2, True),
    ("Beverages", "Bottled Water", "500 ml", 0.08, True),
    ("Desserts", "Chocolate Brownie", "Warm fudgy brownie", 0.4, True),
]


def nice_major(p: float) -> float:
    """Round a price to something that looks like a menu price in any currency."""
    if p < 10:
        return max(0.5, round(p * 2) / 2)
    if p < 100:
        return float(round(p))
    magnitude = 10 ** (len(str(int(p))) - 2)
    return float(round(p / magnitude) * magnitude)


def build_menu(cuisines: list[str], per_person_major: float, seed: int, max_items: int = 12) -> list[tuple[str, str, str, int, bool]]:
    """Returns (category, name, description, price_minor, is_veg) rows."""
    rng = random.Random(seed)
    known = []
    for c in cuisines:
        c = ALIASES.get(c.strip(), c.strip())
        if c in LIB and c not in known:
            known.append(c)
    picked: list[Dish] = []
    for c in known[:3]:
        dishes = LIB[c][:]
        rng.shuffle(dishes)
        picked.extend(dishes[:4])
    if not picked:
        picked.extend(GENERIC_MAINS)
    # one drink and one dessert unless the restaurant's own cuisines already supply them
    extras = GENERIC_EXTRAS[:]
    rng.shuffle(extras)
    have_cat = {d[0] for d in picked}
    for d in extras:
        if d[0] not in have_cat:
            picked.append(d)
            have_cat.add(d[0])
    seen: set[str] = set()
    out = []
    for cat, name, desc, w, veg in picked[:max_items]:
        if name in seen:
            continue
        seen.add(name)
        price = nice_major(w * per_person_major * rng.uniform(0.92, 1.1))
        out.append((cat, name, desc, round(price * 100), veg))
    return out
