-- The always-live simulated demo match.
INSERT INTO matches (id, title, simulated, max_overs)
VALUES ('demo', 'Coastal Comets vs Highland Hawks', true, 20)
ON CONFLICT (id) DO NOTHING;
