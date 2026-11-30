UPDATE geo_data_sources
SET name = 'PhilAtlas Getafe profile',
    source_url = 'https://www.philatlas.com/visayas/r07/bohol/getafe.html',
    license_name = 'Authorized data use',
    license_url = 'https://www.philatlas.com/terms-of-use.html',
    reuse_policy = 'Use only within the rights-holder permission obtained by the Municipality; attribute PhilAtlas and honor its terms.',
    enabled = TRUE,
    reference_only = FALSE,
    updated_at = CURRENT_TIMESTAMP
WHERE source_key = 'philatlas_reference';
