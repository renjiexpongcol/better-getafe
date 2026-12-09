export default function HealthServices() {
  return <>
    <section className="department-section" aria-labelledby="outpatient-consultation-title">
      <h2 id="outpatient-consultation-title">Availing of Outpatient Consultation</h2>
      <p className="department-prose">
        The Municipal Health Office (MHO) offers outpatient consultations to anyone who needs
        medical assistance. The service helps prevent, diagnose, and treat illnesses and provides
        appropriate medical care.
      </p>

      <h3>Procedures</h3>
      <ol className="department-instructions">
        <li>
          The midwife on duty asks why you are seeking consultation and records your details in the
          dispensary book or Daily Service Record.
        </li>
        <li>
          The midwife takes your medical history, checks your vital signs, and records them in the
          Individual Treatment Record (ITR) form. The midwife then refers you to the physician on duty.
        </li>
        <li>
          During the consultation, the Municipal Health Office physician on duty performs the following tasks.
          <ul className="department-instructions">
            <li>Examines you.</li>
            <li>Prescribes appropriate medicine and gives medical advice.</li>
            <li>Refers you to the assigned staff to receive the medicine.</li>
          </ul>
          <p className="department-prose">
            If hospitalization is required, the physician completes a referral form for the hospital of your choice.
          </p>
        </li>
      </ol>
    </section>

    <section className="department-section" aria-labelledby="health-services-title">
      <h2 id="health-services-title">Health Services</h2>
      <ul className="department-instructions">
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-immunization.html">Immunization</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-maternal.html">Maternal Care</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-family.html">Family Planning</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-dental.html">Dental Examination/Tooth Extraction</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-natp.html">National Anti-Tuberculosis Program</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-medcert.html">Medical Certificate</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-sanitary-permit.html">Sanitary Permit</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-sanitation-clearance.html">Sanitation Clearance</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-nutrition-counseling.html">Counseling on Nutrition &amp; Family Planning</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-health-premarriage-counseling.html">Pre-Marriage Counseling Seminars</a></li>
      </ul>
    </section>
  </>
}
