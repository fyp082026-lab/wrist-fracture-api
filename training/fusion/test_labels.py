from training.fusion.labels import fracture_classes, primary_class, segments_in_code


def test_physeal_metaphyseal_shaft_letters():
    assert fracture_classes("23r-E/2.1") == {"physeal"}
    assert fracture_classes("23r-M/3.1") == {"metaphyseal"}
    assert fracture_classes("22r-D/2.1") == {"shaft"}


def test_several_codes_in_one_cell():
    assert fracture_classes("23r-M/3.1; 23u-E/7") == {"metaphyseal", "physeal"}


def test_alternative_spellings():
    assert segments_in_code("23u-E7") == {"E"}
    assert segments_in_code("23u/E/7") == {"E"}


def test_other_bones_and_blank_cells_give_no_class():
    assert fracture_classes("72B(b)") == set()
    assert fracture_classes("") == set()
    assert fracture_classes(None) == set()


def test_primary_class_prefers_physeal():
    assert primary_class("23r-M/3.1; 23u-E/7") == "physeal"
    assert primary_class("23r-M/3.1") == "metaphyseal"
    assert primary_class("") is None
