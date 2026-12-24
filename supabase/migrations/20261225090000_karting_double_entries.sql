-- Karting tracks that the source has twice (same name and spot, or the same address): one of each stays
-- and the others are merged into it, as admin_merge() does, so the back-end can undo each. The one somebody
-- logged stays; where two of a set were logged, the second is left for a person. The list in this file is
-- made by sameTracks() in scripts/import/catalogues/karting.mts, surest entry first.
do $$
declare
  s record; e record; v_keep bigint; a public.entities; v_members jsonb; v_added jsonb; v_alias boolean; v_done bigint[] := '{}';
begin
  for s in
    select keys from (values
      ('{702bb62a-e818-46c8-9c4e-b52f3d324c57,47995e83-c969-42df-a659-9dfc65c8b451}'::text[]), -- TeamSport Go Karting
      ('{78d7a520-a7cb-4c25-9752-24ec683348d7,4a5c0b49-6526-49cc-bb5f-d1f6ca9cad8c}'::text[]), -- TeamSport Go Karting
      ('{8e091b45-4cf7-4415-bf2a-236eaa0c359a,c950f83b-8beb-4516-81d7-b991a29efd77}'::text[]), -- Karting La Vila
      ('{feea03ec-8f94-4f04-bb81-ab6cd64345b9,87293e64-829c-422b-b438-d3dbb2420f2a}'::text[]), -- Pista Kart e Minimoto Sbiello Park
      ('{e72dd9bf-aca6-4e08-8d73-4cf3ddf3a13e,e0e35996-c72a-4900-8ff8-5f650d1410fb}'::text[]), -- Team Karting
      ('{40d20c23-9fc3-49e4-a90e-a6816f912699,754acba6-019c-44da-af5d-62ef2d31530f}'::text[]), -- Kartbahn Ampfing
      ('{ebab57d0-2d92-48d0-be4c-0bb8be4d17b1,b1737162-92c5-4557-a9b1-794937d8fbc4}'::text[]), -- Midland Karting
      ('{dff39734-a5a6-4161-93e3-6636fd90920d,196d7a66-ec32-410f-b99e-6a83f486c842}'::text[]), -- Kartodromo Touch & Go
      ('{d7392f03-2173-4128-8f95-cedac8271a81,a9914c15-b48c-4d70-a9b1-3f3537413636}'::text[]), -- Kartbahn Schwarzbach
      ('{d396a179-756b-43db-8b12-b66f025b9018,6ab7e3d5-78fb-413f-87ad-9bb9b9185fc9}'::text[]), -- Raceview Karting
      ('{e912f3e6-73fe-4421-ab4b-68f97e5c2a0d,42520001-d8cd-45f1-8497-9479f92c52b0}'::text[]), -- Kartódromo Internacional Aldeia da Serra
      ('{d17d0f20-f546-46d5-abca-330cd3dc918f,648c5e40-d1df-4226-b497-d0e827b81a0a}'::text[]), -- Karting Indoor Tenerife
      ('{33c8c9b2-c611-4287-b067-f973fde061ea,f8368371-fe70-4a9d-a295-5b02cceb69c8}'::text[]), -- Kartodromo 90
      ('{dbbfece5-0014-4fbd-894b-8a004ba17ee2,d26257ec-5f35-4500-8b0c-a8b74de1cbe8}'::text[]), -- Paris Kart Indoor
      ('{bc8758f8-b29c-4bad-b6aa-40f307ba051e,76a2fdcc-e49f-49d2-aa2f-aed84f6e4c56}'::text[]), -- Sundgau Karting
      ('{f059c122-8623-4f4b-a8ec-7becdd628447,03b69d48-7b03-4772-a185-4527c49e8c35}'::text[]), -- TeamSport Go Karting
      ('{6207ff7b-ba62-4a07-9be5-3f48cd44a1e5,ab0d4744-5741-41ca-b602-d12237bd43ee,6e95c10a-5bd1-42a1-9b09-1bce2d7a3717}'::text[]), -- Kartodromo Napoli
      ('{f18c404e-d354-4c4c-93a8-6d7a44502ba9,dd5f49d9-5dad-45a9-b8cf-307bb8b305c2}'::text[]), -- Kartbahn Amberg
      ('{5a76ebab-3aa6-46cf-b29a-b1d280f0f549,ebbe8a2a-7573-47e9-8c58-0739c465eb32}'::text[]), -- Kartódromo de Évora
      ('{71c3f14a-2cb1-4b07-b611-9a0be0bbc5ba,4cf0d561-97d2-4c42-8763-91e076b00afc}'::text[]), -- Karting Soto de Dueñas
      ('{98c99165-2411-47e5-8343-baa3c8e8bc26,3c38003f-6b4c-4e85-866a-738ac3402815}'::text[]), -- Lockarps Gokart
      ('{855fdf01-d92c-4f7c-8ad5-501cd6fcfecd,b030f325-8dc2-410f-b54c-1ede9051784f}'::text[]), -- Kartodromo Internacional de Ascurra
      ('{9cb010e0-4312-4fd6-b682-9a237002e9cf,980ff9e7-b2a6-460e-a163-c9d370b462b2}'::text[]), -- A.S.D Punto Kart Garage
      ('{8d73fc6b-7b6c-4839-94cb-b10308411d62,67e2bd65-a7ff-4775-b2d4-98538ae7775b}'::text[]), -- Frasnelli Kart
      ('{42ce28a1-58f5-4ad8-bc17-12f6a0873605,50938809-215a-4b45-b888-35a1bdb4108e}'::text[]), -- South Garda Karting
      ('{fd0e8a2a-dffc-4aa0-9caa-b8bc91dc9bf7,0c9efa63-bf58-4de6-944f-f04158077414}'::text[]), -- Kart Bela Vista
      ('{eb9261d8-d587-443b-a953-23c9cde015f1,e9bdf9c2-9af8-497b-9215-c05c6bee8bc2}'::text[]), -- Pista Kart Bosco
      ('{06f4356c-17e4-418d-8c68-94786b14e1da,4386e1cb-07d0-43ae-87d3-1ccb0c5e255c}'::text[]), -- High Caliber Karting and Entertainment
      ('{5662acbd-8e40-4973-96aa-af6994253c27,deb26208-a53c-4638-89db-d2d5738bbdeb}'::text[]), -- Apex Kart Racing
      ('{ebe9c228-0443-4d5d-a558-29206a39ba6a,e9899ecc-2652-42f4-baeb-552c103b8881}'::text[]), -- Gateway Kartplex
      ('{c26a2349-79fb-435d-b578-f08bb40484da,e2181fc7-4bef-4a3a-a37e-8c7e99433119,6d83f094-ba51-4ada-8c00-cb8f1cf7158c}'::text[]), -- Kart Landes 40 - Circuit De Karting Escource
      ('{24ac6f43-b281-47ec-a573-5f3f3254b78a,948a77d3-6ed5-4d99-9906-13fe82169094}'::text[]), -- Karting Vallee de l'Arc
      ('{d6b6e845-fbdb-4f6d-9b6b-8dbdd9231348,a04fa8b5-cee6-423a-8f4a-3d125c184505}'::text[]), -- RC Kart
      ('{ba9334f9-0703-4d73-8d61-4e61f824044a,95823512-6586-4bd4-8b35-f2dcba3e2eba}'::text[]), -- Townsville Kart Club
      ('{871ad502-47ac-4003-8f41-6b6aa4f926ed,e1bd95a2-0fa1-4a1e-8414-1c4c175d774c}'::text[]), -- Kart Circuit Autobahn
      ('{a498932a-bc1e-43c8-83b2-c51fba8e03a7,811b629f-8b57-42d5-a98e-1ed147dc7ce6}'::text[]), -- Hollywood Kart Planet Udine
      ('{de5c166d-9c04-46b4-9b3c-6f3649ca1e15,45e0e1a0-2ab4-4df9-acc4-97897b8b399d}'::text[]), -- Rissington Kart Club
      ('{3922d49f-86a8-48fe-9c53-6f606f8a1243,6fc466ac-163b-4edb-958f-04ce3428c755}'::text[]), -- Karting KZ2
      ('{4306cb47-f6c8-44a0-b619-85fc508d93fa,66b6454c-f826-4ba0-b450-e6ca9472c08c,fdf3988d-7529-4756-bb5b-383d1d26df03}'::text[]), -- Pista D'Oro Kartodromo
      ('{0bb80921-28b9-4753-8704-f80b4aaba6d5,3b4750eb-325a-4f9b-a195-3c6e86584e6a}'::text[]), -- Go Karts Can Pastilla
      ('{47bcb523-6baf-40be-901f-a3509f38bb2a,faa02094-c3d2-468d-bb77-be20d7cd1465}'::text[]), -- Karting Javea S.l.
      ('{b4553d80-5bba-4a11-9440-2d050c604f57,27d93faf-2aff-4c99-a936-ba3660dc1790}'::text[]), -- Tor Kartingowy Pole Position
      ('{efcb51c5-fd41-4e62-ab1e-5d4b2b4f06f4,2bee713d-2d51-4887-8a5f-fdcd2abe7f6e}'::text[]), -- Ada Karting
      ('{cb29a2d2-a3a1-445d-a10e-1129c126b3fe,4083c603-9049-4459-b03a-2da9241b0009}'::text[]), -- Formula Karting
      ('{e4e6dc67-6915-4205-8d9a-7954ab711926,c73907af-6c7e-4dc9-9da1-50b0581b6b27}'::text[]), -- Geelong Karting Club
      ('{aa85db12-d3aa-47dc-a495-bf08d6c62e6d,aa7ec377-78ab-4870-a4fc-5574773cf8f2}'::text[]), -- Speed Garden Kart Indoor
      ('{a83edb27-0fa3-49f1-b39f-c2daaf17383b,6ef30418-f824-49d1-9827-2b2ea684e540}'::text[]), -- Karting centar Podgorica
      ('{25f870e7-cdad-4952-b448-8d442451c3f5,db1a7b54-2728-4831-90be-d1031e2bb09e}'::text[]), -- Grenfell Kart Club
      ('{89d9192d-b7eb-4743-aa35-d691c8c3e257,a46ef77f-c436-46c7-939f-1f0bca8195fa}'::text[]), -- Red River Kart Club
      ('{2bc97487-0467-42a3-894b-0fed38e11f2c,0e170c68-9f27-41da-a2ed-30fd0fd3ef20}'::text[]), -- Monza Kart Arena
      ('{3c64252c-efad-4acc-b7db-63bab4925039,27ab9ed1-3823-45bc-8bcf-40d5125a06d6}'::text[]), -- Havoana Land Karting
      ('{206dc3c4-c02f-48ca-adaa-d3c3a4b51d03,e2409d2e-d88a-4820-8b0a-efcd4edee3b4}'::text[]), -- Circuit Elceka
      ('{73ae8b32-431b-4b58-b4c1-944fc3cf86d8,d91cc347-d73a-4954-807a-f0f351f77ceb}'::text[]), -- All Star Karting
      ('{4329312c-0b90-4f7c-9336-ca599d830c49,c355deaa-3b8b-40b0-ac9c-1b550f41aff0}'::text[]), -- Gokartas.lt
      ('{3cf67a23-b0f5-459d-8b7e-22d47fbc7e21,fbc90bc6-9e4e-4621-913c-2509b92e1570}'::text[]), -- Karting Ciuperceni Satu Mare
      ('{1121e72b-d6d0-485c-9d8b-1b4c86c7dd5e,af3ac885-c861-4ef7-8f26-2bdc5ccc6953}'::text[]), -- Kartódromo de Itajubá
      ('{f50c4e05-5362-4c89-846b-503497f68049,7f85e286-2acd-43d2-ad55-a224c5194957}'::text[]), -- Kartodromo Internacional de Zarate
      ('{6c41ae3e-50a1-4b96-a34b-8647d62d236e,7be9ccc8-07c1-4cbb-a1c7-d452fc37d7d7}'::text[]), -- Go Karts Sta. Eulàlia
      ('{34632a9e-d800-4d99-9e42-a2c5c586b0a0,3d578503-5096-410a-b915-7387eb0cae28}'::text[]), -- Toners Lake Karting
      ('{80e19cdd-5d1b-4812-97a7-665e086eea23,5f321ec8-67a6-46d4-bb7c-0bddd392c330}'::text[]), -- Point Pelee Karting Club
      ('{cdf4c617-931f-4a17-a550-ae37140c4c86,144ac97b-7617-4fbe-8fff-18b454debe3c}'::text[]), -- Electro Karting
      ('{46a752cb-cbef-4223-93e5-9dbe1ce9944b,89bf3520-f996-4f59-b299-0fa9a0a03dbb}'::text[]), -- Hot Kart Racing Galleria Mall Arad
      ('{84c62151-b0f6-4de6-9085-f2ba0ce5ea03,f9f43a0d-f03b-4356-8a48-0fb5fe6dfdd5}'::text[]), -- Kartdrive
      ('{6240f238-9ed0-49c8-94b4-16beea5953d3,83467e30-35ca-43c6-8658-9419a1444c5e}'::text[]), -- Bradford Kart Racing
      ('{dc41483b-9919-494d-8131-741c0b316778,d74ad90a-1ee2-4db3-a4eb-ed6783fc57cc}'::text[]), -- LeMans Go-Karts
      ('{20efeedb-b877-439a-bb14-6c0e6fd84cac,3f9d86f2-da69-49d0-aa23-7d70562334d0}'::text[]), -- Kart cwb
      ('{889a3bdd-0ea3-4238-87f3-1013ee4a657c,e88dd013-fbdb-4302-a2ff-4316225cb168}'::text[]), -- Weirs Beach Go Kart Track
      ('{798a8104-e155-4d62-9012-5f953945fbaf,db9b8fd6-1d99-48f6-ac2c-4e4428ef2b08}'::text[]), -- カートショップ ヒーローズ
      ('{7f683c92-fb24-4046-b9e9-4a21a73e2d53,87205d6a-0da2-4c23-a491-2645044fe645}'::text[]), -- Mow Karts of Marshall County
      ('{48ccd620-5e3c-4b5c-9167-cb2027cd14f7,90bba572-c432-4464-8f7e-b25434a0e2a4}'::text[]), -- Carson Kart Track
      ('{e8883035-e988-4605-b90e-34078a36f971,4b082e07-3577-4d48-a587-3f0930e0be8b}'::text[]), -- Circuit Karting de Douvrin
      ('{d033996f-a669-4a08-89fa-871066cdc0bf,b5330f1c-7650-4e42-8a25-7ecff027d6a6}'::text[]), -- Aberdeen Karting Club
      ('{770aa3fd-f19b-4c6f-be39-5d10c416c6d3,955cb8e8-c19c-4117-80b8-8b224733f237}'::text[]), -- Karting by drivingcamp
      ('{0a0c5812-228d-437a-901a-a2923500b6a1,5d69710f-fbf0-40b3-b16a-1b43829c5060}'::text[]), -- Planet Kart Cross Middle East
      ('{2f1821d0-eb27-4e75-b877-6e37051e3ba3,6bda9675-a439-4481-b76a-f140d6b87c4c}'::text[]), -- Mersey Indoor Karting
      ('{831fff24-1af4-431d-b867-894e528ee931,90aa6578-2904-4450-9744-c7feb75c9570}'::text[]), -- Safari Kart
      ('{7488757d-2096-4285-aabf-8d8ccb1043ff,c74d677b-0928-4f25-8c0d-849ed8d12c8b}'::text[]), -- Raycer Powerhouse MAEPS Karting Circuit
      ('{9c8bffdd-9804-4084-be7b-a25f0fce8085,80e659d4-427d-416c-896a-27778961e2fb}'::text[]), -- Ice Kart Lavarone
      ('{79862358-1973-4a45-a2f3-9d305003ac81,1f64edd6-7991-43b2-8e8d-eb28388b6804}'::text[]), -- Kartodromo Felipe Rojas
      ('{b2e929ec-ccbd-4f46-9e1b-bb447d4564d2,80ea3a3f-c488-47d7-a842-e9d4c56eea1c}'::text[]), -- Kartodromo La Chutana
      ('{157bb485-de7a-423a-b1b9-fb55a0c4ede0,a543c690-5182-4c99-89fa-d919c1f9fa9c}'::text[]), -- Pistă de karting
      ('{aabc1422-eeb6-4ac4-b982-83f82f50c7c0,9b185a6e-41e4-4a71-8b5b-08783277cb1c}'::text[]), -- Karting de Beauvais
      ('{f725c8d8-59ed-4dd5-8d08-45c26d52fcd9,fb05037a-53d2-4382-bc2c-50f79e581035}'::text[]), -- Grand Prix Go Kart&Kızılören et mangal&Kafeterya&Lunapark
      ('{51c1abc5-a9d7-49e0-ac5b-7d3b5b6cf629,e6cbdc6f-7ca4-43bc-a3f9-346ec23f7e5e}'::text[]), -- KGV Drifting
      ('{bcda7c73-5d15-4617-97cb-7dc931ff89d1,978da9ef-bcda-4b30-bae9-2461b61337bd}'::text[]), -- Karting Centar F1 Budva Jaz Beach
      ('{95106310-22fa-4b18-a075-012c6e0d2a98,d74e5553-5bbf-4a2e-be7d-79f81bea905b}'::text[]), -- Karting W28
      ('{9f9d728f-0e26-4c14-bf1f-bf17825d8b39,b0fedd0f-08bd-4067-a195-267c08a79731}'::text[]), -- L'Afriklub Karting Lome
      ('{56665426-7131-435e-9bef-5cef0c80211a,7d34888f-77ad-49df-9061-4a282ce7490d}'::text[]), -- Somabay Raceway Go-Kart
      ('{fac9613b-dcc4-4c73-b08d-fe4958d3d47e,437d60ba-8eca-4b90-b1e9-72942ec93867}'::text[]), -- Картинг-центр «Жага Швидкості». Буковель.
      ('{f5070804-545c-4ed0-8cae-e69c524ec26e,fce2f893-d437-4d68-8a3a-e68f40c24bbb}'::text[]), -- Yreka Outlaw Karts
      ('{00b2ba77-46aa-4bb7-9a06-ee5c8942ef98,37e0dd88-9fb3-4ec9-9800-096d448bbb96}'::text[]), -- Kartódromo Arena Kart Moc
      ('{13502fc3-1ca4-43c7-92ec-dcc3bed69e32,ccc39ac8-a0c3-40c9-abe9-daf361e7ee18}'::text[]), -- Taç Mahal Go Karting
      ('{03e41a85-4c7d-4874-aaaf-03e2985254c6,1c16b469-91e3-4232-b2f1-5a6037e9c227}'::text[]), -- Marc Gené Karting
      ('{5e659876-3711-41f3-991b-8db13fdaa2e4,ca838118-acbf-4a90-979e-2035c3db9802,57065035-46d0-4d1e-8c6c-2f135b7d3b76}'::text[]), -- F1 Go-Kart Polychrono
      ('{9c42db8a-dc6b-4ac1-b0d2-3dddc067339d,503f0958-a1be-4bce-9807-a447d0e1fbe4}'::text[]), -- Super Kart in-door speed
      ('{a9419bb2-4f21-47de-b42f-d92974e96a76,e0a3f96d-09d6-4d61-9b91-69c857d38354}'::text[]), -- Kartbahn Emslandring
      ('{1ac92fc3-47ed-4782-9437-55736544afca,acca08a8-7789-4d21-8be8-951a892488c1}'::text[]), -- Karting Centar Bijeljina
      ('{471e2034-45b9-4368-a651-bb54ef6e982d,5ea4e3d5-1dc2-4c18-96fb-9b46460f8a9d}'::text[]), -- Puchong Go Kart
      ('{56736345-c0d7-401e-bdcb-58d73d67bd8e,6ec87f89-0820-4853-98be-d6ceccf59ed0}'::text[]), -- Karting 92
      ('{e0071f78-a648-4456-a526-b557e7fcd58e,a992829a-9e79-41f2-9faa-555327216202}'::text[]), -- Pista Go Kart Due Mari
      ('{30ffd275-cc74-49e0-b397-ef3007192d61,b02d3ac4-7a61-48f3-b559-d51e3c7eba09}'::text[]), -- Go Kart Kallithea
      ('{12bcfa61-f71f-47ac-af5f-d3fc36c37b67,caa3c2fe-cd4a-48ed-af55-7cb4316d94e2}'::text[]), -- Pista Kart Serrwn
      ('{88567219-bcb5-44b7-8685-02fdeac14d9d,aae45af4-1924-49f3-8947-f504a2a98793}'::text[]), -- Corozal Karting Club
      ('{c1835f56-2e76-4882-9bf0-ca3b3fc63938,25b84725-8dce-49df-9c6b-652c69c48b07}'::text[]), -- K1 Speed - Indoor Go Karts, Corporate Event Venue, Team Building Activities
      ('{63ba86ca-128c-4e25-b155-2780b3c477ad,ac26efd5-bcfd-4b33-a4a2-90aa0cba92c8}'::text[]), -- Kartodrom Driloni
      ('{7bb0e9d6-9f69-4816-9a78-1bf0cdc52496,46b6c939-73ef-4a03-b765-1306121410dd}'::text[]), -- Rusty Go Karting
      ('{af4f1243-32fd-4d87-9913-7ba93de748e0,a93aba43-5ff5-40df-b11c-8a6190629fa9}'::text[]), -- Kartodromo Fray Bentos
      ('{050150ec-0e87-47f0-997f-a702e2333c17,0e64614e-2892-4a08-a7e9-b43ef79fcb86}'::text[]), -- Go kart Kuala Selangor
      ('{5f91bf7d-3686-416a-a11a-e3d091eb04b6,646e9995-6744-4e38-a74f-016de6e51a4e}'::text[]), -- On track karting - קארטינג טייבה
      ('{53d763b8-56dc-4353-bd4e-bf75ef505417,95da2b35-2054-4c48-b60c-db5092ed9b55}'::text[]), -- I-45 Karting Complex
      ('{6025c585-b628-46cf-b3bb-02b12a122ad0,869dc395-5a98-4bf0-9182-af3926998cdf}'::text[]), -- Karting Arena - Adrenalin Kart
      ('{bd1e6ae8-d5d8-4cfb-969e-0f452d6b7439,bb655c16-62be-4b07-ade5-85b4e2015ab1}'::text[]), -- Karting vallenar
      ('{cc36b898-1942-4249-a5ae-181e4b5a3f01,a592c4da-700d-43f6-ac28-0403c36f5555}'::text[]), -- Mas Gokart İstinye
      ('{61d96d20-da81-4b7e-9e6b-0baa1d81a588,1b12e50b-77f2-4d46-a245-e4cf423d844c}'::text[]), -- Pınar Kart Beauty
      ('{9079aa29-6d66-4be6-9a2c-edc47e40d140,62ab65d5-c6a2-4aeb-8963-825e635ff72b}'::text[]), -- Kartbahn Root
      ('{d7211d6e-bf26-47a8-9f81-5051e808d802,d814a61d-0110-43d4-8090-b9027eb2169a}'::text[]), -- Sunraysia Kart Center
      ('{56361eaf-7f53-408e-b3c8-63889b3305eb,fe1d1472-a8a2-4db7-8592-291a5dd5fa0f}'::text[]), -- Langkawi Go-kart
      ('{3b33206f-5cf8-4e44-9fc3-c6467487e32b,619cd764-a136-4d49-b5fc-5fca0bb71611}'::text[]), -- Go Kart Pro - Karting Electrique
      ('{308aef03-55e5-45f0-82d0-aaf753e8baeb,4f5e8af9-5fed-413d-9d04-423d728aa53e}'::text[]), -- Vara kart
      ('{c5c3c5f3-fb3c-4c3e-abb0-2d3dda2b13ea,a34c2bcd-26f1-4bcd-9d14-87e510c9099b}'::text[]), -- Kartodromo de Pelotas
      ('{40593353-faf0-49bc-93e8-30a4a7ddc9a4,64665309-603c-4e9e-93ae-0e103562904b}'::text[]), -- Kartódromo Montalegre
      ('{00702f59-6fb3-4ae7-9019-9c51929e16f8,fac47962-d9ef-4d86-9030-089ec9cdf23a,e8d2ddcd-25d3-4b6d-88bc-380579dd79db}'::text[]), -- Neo Go-Kart
      ('{a62faa5c-bd0f-4459-9436-7de943a92ee4,20218ffe-2eb2-46ce-aee3-8a380eb5af04}'::text[]), -- Simraceway Kart Track
      ('{4c3ad32c-d7f6-4264-a75c-409c2f556632,3e8e3677-3ce6-4227-b125-1dcd44735301}'::text[]), -- 360 Karting
      ('{1197a54c-943f-45b0-bee2-64df2774494a,619b7ee2-4c3a-4b6c-8b4c-28375abcd6ed}'::text[]), -- Checkered Go Kart Ilocos
      ('{70f3a831-4d42-4146-8721-a139f4e24a65,f7141574-7d67-4bf2-8a54-d4feddb788e4}'::text[]), -- KIT International Karting Circuit
      ('{14c39c57-7214-4515-b8c5-3e3a0b5573af,2dd48ab1-32a9-4781-a3a5-317a90e08c22}'::text[]), -- Go Karts
      ('{d9f805dd-1b9b-4eb4-aa89-1d8ce3eb81bb,d76a2f5f-3f98-4e48-ad36-10554c77aa5e}'::text[]), -- Cina Racing Kart
      ('{408b00b1-50e2-4dc5-a04b-a8c940a664b3,47dedf90-aa95-4d19-a31d-f9b26dd7a7f7}'::text[]), -- Kartodrom
      ('{ff351fc9-b6dc-46ed-885b-9c67a7381f9d,61da8c05-fbe0-4cfc-a8b5-3ad59ed80a28}'::text[]), -- Drift Kart Brasil
      ('{ec01b613-fe9f-461e-bdb9-fffc55a1c79c,51f4f55a-410d-4338-b0d3-816bf862a021}'::text[]), -- Autocross d'aurel & Kartcross
      ('{387022ab-8ac5-43ca-8f34-731605ecf970,224233e3-9bea-4daa-b926-81a57e324e1f}'::text[]), -- Kart drivers Club
      ('{01ebd45b-b682-4e6c-a76c-ca1ecf8dd3da,69b31e60-becc-48d1-b6cd-ec7cf985b49c}'::text[]), -- Maharakarting
      ('{1cffc8be-88ae-41f4-bd83-41553d1efc38,faedaf0b-1795-401e-8ea3-086c64ea4dd0}'::text[]), -- Plentong Karting Circuit
      ('{62209c84-fbac-490e-acf3-f8a65cd54316,a940ff27-e152-4e2f-9806-121973862cae}'::text[]), -- Phoenix Karts
      ('{3509c1aa-685a-463e-aef7-c0574ee2da6a,3a2b3a6b-95d3-4a1b-bc6b-efe07b4ca70b}'::text[]), -- Xtreme Karts Medellín
      ('{9acfffce-16c2-487d-9226-8cb60812a47f,1881361e-a686-4030-bb57-eefa659cfb27}'::text[]), -- Falls Kart
      ('{cb6ca35c-301f-43fa-9439-1cd9f5db89bc,d98b24b5-985f-456c-9559-83f395e23ac4}'::text[]), -- Conkas Kart
      ('{f28f1186-748b-4257-a19d-ea91a3d1fe95,834d786b-f6eb-434e-b41b-cdf3f8c9f157}'::text[]), -- Clobs Karting
      ('{4b1f415e-3aac-4fa6-abbd-eaeeb5f6d32d,ce2e6692-89f3-45df-b1b4-24d42a1c9988,8feceacb-9dea-4702-ab94-ac6d24a0a047}'::text[]), -- Go-Kart Circuit
      ('{8ba9a0f3-e2b7-485f-a57e-4b72277beb55,298b64c2-143d-4821-b3ac-481b3d5ed56f}'::text[]), -- Pista Kart
      ('{6287dbf1-9e91-40f8-9d77-3106886be9a8,be0739cc-29d3-4f69-949a-fe6e887d4118}'::text[]), -- Furkan Go-kart Oyun Ve Eglence Merkezi
      ('{95ca1db3-b168-4f9e-9438-396f4cf1b169,b0572f21-4d9b-4854-81ac-df56d5803c3c}'::text[]) -- Satyam Kart
    ) as sets(keys)
  loop
    -- The one that stays: logged, then edited by hand, then the surest.
    select x.id into v_keep from public.entities x
    where x.source = 'overture' and x.natural_key = any(s.keys) and x.status <> 'merged'
    order by exists (select 1 from public.logs l where l.entity_id = x.id) desc,
             x.overrides <> '{}' desc, array_position(s.keys, x.natural_key)
    limit 1;
    continue when v_keep is null;

    for e in
      select x.id from public.entities x
      where x.source = 'overture' and x.natural_key = any(s.keys) and x.status <> 'merged' and x.id <> v_keep
      order by array_position(s.keys, x.natural_key)
    loop
      if exists (select 1 from public.logs l where l.entity_id = e.id) then
        raise notice 'Thing % was logged, as was its double %: left as it is', e.id, v_keep;
        continue;
      end if;
      select * into a from public.entities where id = e.id;

      -- What the one that stays doesn't say, the other may. Nothing somebody set or emptied by hand.
      update public.entities k set attributes = coalesce((
          select jsonb_object_agg(f.key, f.value) from jsonb_each(a.attributes) f
          where f.key in ('city', 'address', 'website', 'setting', 'closed', 'reopens')
            and not k.attributes ? f.key and not k.overrides ? ('a.' || f.key)), '{}') || k.attributes
      where k.id = v_keep;

      select coalesce(jsonb_agg(to_jsonb(m)), '[]') into v_members from public.list_members m where m.entity_id = a.id;
      with added as (
        insert into public.list_members (list_id, entity_id, ordinal, rank, pinned, excluded, valid_from, valid_to, note)
          select list_id, v_keep, ordinal, rank, pinned, excluded, valid_from, valid_to, note from public.list_members where entity_id = a.id
          on conflict do nothing returning list_id)
      select coalesce(jsonb_agg(list_id), '[]') into v_added from added;
      insert into public.list_added (list_id, entity_id, user_id)
        select list_id, v_keep, user_id from public.list_added where entity_id = a.id on conflict do nothing;
      delete from public.list_members where entity_id = a.id;

      with x as (insert into public.entity_aliases (entity_id, alias, source)
          select v_keep, a.canonical_name, 'pinpoint' from public.entities k
          where k.id = v_keep and lower(a.canonical_name) <> lower(k.canonical_name)
          on conflict do nothing returning 1)
      select exists (select 1 from x) into v_alias;
      update public.suggestions set entity_id = v_keep where entity_id = a.id and status = 'open';
      insert into public.entity_merges (merged_id, surviving_id, reason) values (a.id, v_keep, 'same track twice')
        on conflict (merged_id) do update set surviving_id = excluded.surviving_id, merged_at = now(),
          reason = excluded.reason, unmerged_at = null, unmerged_by = null;
      update public.entities set status = 'merged' where id = a.id;
      perform public.note_edit('merge', v_keep, null, k.canonical_name, a.canonical_name || ' merged into it',
        jsonb_build_object('from', a.id, 'status', a.status, 'members', v_members, 'added', v_added, 'alias', v_alias))
      from public.entities k where k.id = v_keep;
      v_done := v_done || a.id || v_keep;
    end loop;
  end loop;

  if v_done <> '{}' then
    perform public.refresh_entities(v_done);
    perform public.recompute_touched(v_done);
  end if;
end $$;
