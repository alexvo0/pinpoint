set lock_timeout = '8s';
-- National parks that may be on here twice, for To review, Doubles in the back-end. Found by looking once at all of them
-- (a name or a spot that is close, or the same name in the same country); a load only looks at what is new or moved.
-- Nothing is merged here: each pair waits for an answer, and one that was answered before stays answered.
select count(public.note_double(a.id, b.id))
from (values
    ('Q19057544', 'Q22252139'), -- Bang Lang
    ('Q4930049', 'Q6063059'), -- Blue and John Crow Mountains
    ('Q1010032', 'Q56567847'), -- Bunya Mountains, and (Recovery)
    ('Q586786', 'Q122228450'), -- Cape Range, and (South)
    ('Q2456076', 'Q6373357'), -- Chorazin, and Karraza, Khirbat
    ('Q64855114', 'Q108582041'), -- Deva Vatala
    ('Q49482738', 'Q217136'), -- Denali, and Park and Preserve
    ('Q1068068', 'Q15216287'), -- El Cocuy
    ('Q1384276', 'Q21928716'), -- Expedition, and (Limited Depth)
    ('Q1495137', 'Q108908670'), -- Gashaka Gumti
    ('Q49495619', 'Q609097'), -- Great Sand Dunes, and Park and Preserve
    ('Q927997', 'Q21932616'), -- Kati Thanda-Lake Eyre, and Lake Eyre
    ('Q24036677', 'Q92251438'), -- Khar Us Nuur, and Har Us Nuur
    ('Q24451', 'Q5600596'), -- Kruger, and Greater Kruger
    ('Q1165318', 'Q139540812'), -- Kwiambal, and CCA Zone 1
    ('Q25197316', 'Q22262586'), -- Lam Nam Kra Buri
    ('Q6673574', 'Q115273895'), -- Longa-Mavinga, and Mavinga
    ('Q1516724', 'Q25389795'), -- Marsabit, park and reserve
    ('Q1273335', 'Q10589778'), -- Mount Elgon
    ('Q80344', 'Q12876760'), -- Mount Olympus, and Olympos
    ('Q1141385', 'Q21925160'), -- Mount Remarkable, and Alligator Gorge
    ('Q1163799', 'Q7054706'), -- North Cascades, and Complex
    ('Q1989158', 'Q12876748'), -- Pindus, and North Pindos
    ('Q1024886', 'Q26770940'), -- Arsuf, and Apollonia
    ('Q1969004', 'Q134599650'), -- Sai Yok, and Sai Yok Noi Waterfall
    ('Q23715572', 'Q114299816'), -- Sierra de la Macarena
    ('Q1792589', 'Q21927747'), -- Tarra-Bulga, and Bulga
    ('Q64858724', 'Q116797092'), -- Tolipir
    ('Q932964', 'Q66976701'), -- Yanchep, and Precinct
    ('Q1122053', 'Q21924863') -- Yuraygir, and Angourie
) as p(a, b)
join public.entities a on a.source = 'wikidata' and a.natural_key = p.a and a.status <> 'merged'
join public.entities b on b.source = 'wikidata' and b.natural_key = p.b and b.status <> 'merged';
