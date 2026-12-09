export default function CivilRegistryServices() {
  return <>
    <section className="department-section" aria-labelledby="birth-marriage-registration-title">
      <h2 id="birth-marriage-registration-title">Registration of Birth and Marriage Certificate</h2>
      <p className="department-prose">
        Act No. 3753 established the Philippine civil register to record acts, events, legal
        instruments, and court decrees concerning a person’s civil status.
      </p>
      <p className="department-prose">
        Register a child’s birth within 30 days at the Office of the Civil Registrar in the
        municipality where the birth occurred.
      </p>
      <p className="department-prose">
        Submit the Certificate of Marriage to the civil registrar where the marriage was solemnized.
        The deadline is 15 days after the ceremony for marriages with a license and 30 days for
        marriages exempt from the license requirement.
      </p>

      <h3>Requirements</h3>
      <ul className="department-instructions">
        <li>Certificate of Live Birth (COLB) or Marriage Contract</li>
      </ul>

      <h3>Procedures</h3>
      <ol className="department-instructions">
        <li>Present the birth or marriage document for registration.</li>
        <li>Wait while the employee in charge checks whether the document was submitted on time and whether the entries are complete.</li>
        <li>
          Wait while the employee registers the document. The office retains two copies for its files
          and sends another copy to the Philippine Statistics Authority (PSA).
        </li>
        <li>The Municipal Civil Registrar signs the registered document and releases it to the client.</li>
      </ol>
    </section>

    <section className="department-section" aria-labelledby="civil-registry-services-title">
      <h2 id="civil-registry-services-title">Civil Registry Services</h2>
      <ul className="department-instructions">
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-registry-death.html">Death Certificates Registration</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-registry-delay.html">Delayed Registration</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-registry-marriage.html">Marriage License</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-registry-records.html">Copy of Birth/Marriage/Death Record</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-registry-endorsement.html">Registry Records Endorsement</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-registry-correction.html">Correction/Change of First Name</a></li>
      </ul>
    </section>
  </>
}
