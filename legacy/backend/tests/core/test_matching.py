from ventra_core.matching import match_product, IDENTICAL, EQUIVALENT, POSSIBLE, REJECTED

REF = {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new"}


def test_identical_requires_all_required_attrs_known_and_equal():
    assert match_product(REF, dict(REF), "phone").match_class == IDENTICAL


def test_unknown_attribute_is_never_identical():
    c = {**REF, "storage": None}
    r = match_product(REF, c, "phone")
    assert r.match_class == POSSIBLE and r.unknown == ["storage"]


def test_condition_mismatch_is_rejected():
    r = match_product(REF, {**REF, "condition": "used"}, "phone")
    assert r.match_class == REJECTED and "condition" in r.differing


def test_different_model_same_function_is_equivalent():
    r = match_product(REF, {**REF, "model": "Galaxy S23", "brand": "Samsung"}, "phone")
    assert r.match_class == EQUIVALENT


def test_case_and_whitespace_insensitive():
    assert match_product(REF, {**REF, "brand": " apple "}, "phone").match_class == IDENTICAL


def test_different_kind_of_item_is_rejected_even_with_same_brand_word():
    sandal = {"brand": "Hero", "model": "RDM", "condition": "new", "type": "sandal"}
    motor = {"brand": "Hero", "model": "Xpulse 200", "condition": "new", "type": "sepeda motor"}
    assert match_product(sandal, motor).match_class == REJECTED


def test_nothing_in_common_is_not_equivalent():
    # the bug behind 'sandal -> motorbike shop': brand unknown, model differs, nothing matched -> was 'equivalent'
    r = match_product({"brand": None, "model": "rdm", "condition": None}, {"brand": None, "model": "Xpulse", "condition": None})
    assert r.match_class == REJECTED


def test_same_kind_different_model_can_be_equivalent():
    a = {"brand": "Eiger", "model": "Kinabalu", "condition": "new", "type": "sandal gunung"}
    b = {"brand": "Consina", "model": "Bromo", "condition": "new", "type": "sandal"}
    assert match_product(a, b).match_class == EQUIVALENT
