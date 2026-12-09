export default function TreasuryServices() {
  return <>
    <section className="department-section" aria-labelledby="business-permit-title">
      <h2 id="business-permit-title">Applying/Renewing a Business Permit</h2>
      <p className="department-prose">
        All enterprises must secure a Business License and Mayor’s Permit and pay business taxes
        before starting commercial operations. Renew the license from January 1 through January 20
        each year. Penalties apply after this period.
      </p>
      <p className="department-prose">
        Business taxes for new enterprises are based on capitalization. In subsequent years, the
        taxes are calculated as a percentage of gross receipts or sales. Payments may be made
        annually, semi-annually, or quarterly. Taxes are due within the first 20 days of each quarter.
      </p>
      <p className="department-prose">
        New applications take up to two days to process, including inspections and clearances
        from the relevant offices and government agencies.
      </p>
      <p className="department-prose">
        A Local Revenue Collection Officer (LRCO) checks whether a renewal applicant still needs
        building, zoning, fire, or sanitary clearances. Renewals take approximately two hours
        if clearances are still needed and 30 minutes otherwise.
      </p>

      <h3>Requirements</h3>
      <ul className="department-instructions">
        <li>Business License Application/Assessment Form</li>
        <li>Community Tax Certificate</li>
        <li>Barangay Clearance</li>
        <li>Police Clearance</li>
      </ul>

      <h3>Additional Requirements for New Applications</h3>
      <ul className="department-instructions">
        <li>Securities and Exchange Commission Articles of Incorporation (for corporations)</li>
        <li>Department of Trade and Industry Business Name Registration (for sole proprietorships)</li>
        <li>Cooperative Development Authority Registration (for cooperatives)</li>
      </ul>

      <h3>Additional Requirements for Renewal</h3>
      <ul className="department-instructions">
        <li>Prior year printout or Mayor’s Permit</li>
        <li>Social Security System Clearance</li>
        <li>Bureau of Internal Revenue Certificate of Tax Payment</li>
        <li>Pag-IBIG Clearance</li>
      </ul>

      <h3>Procedures</h3>
      <ol className="department-instructions">
        <li>Complete and submit the Application/Assessment Form with all required documents.</li>
        <li>
          The LRCO calculates taxes, fees, and other charges and checks the database to see
          whether the business passed the previous year’s inspections.
          <ul className="department-instructions">
            <li>Municipal Planning and Development Office Coordinator (zoning clearance)</li>
            <li>Municipal Engineer (building inspection)</li>
            <li>Municipal Health Officer (sanitary inspection)</li>
            <li>Bureau of Fire Protection (fire clearance)</li>
          </ul>
        </li>
        <li>The Municipal Treasurer reviews and approves the assessment and signs the printout.</li>
        <li>
          New businesses must secure clearances from the following offices. Renewal applicants
          only need clearances from the offices whose inspections the business did not pass
          the previous year.
          <ul className="department-instructions">
            <li>Municipal Planning and Development Office Coordinator</li>
            <li>Municipal Engineer</li>
            <li>Municipal Health Officer</li>
            <li>Bureau of Fire Protection</li>
          </ul>
        </li>
        <li>
          Pay the taxes and fees shown on the printout at the Municipal Treasurer’s Office.
          You may pay annually, semi-annually, or quarterly.
        </li>
        <li>
          Proceed to Window 2 to receive the following permits.
          <ul className="department-instructions">
            <li>Mayor’s Permit</li>
            <li>Sanitary Permit</li>
            <li>Business Permit</li>
          </ul>
        </li>
      </ol>
    </section>

    <section className="department-section" aria-labelledby="treasury-services-title">
      <h2 id="treasury-services-title">Treasury Services</h2>
      <ul className="department-instructions">
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-treasury-business-retire.html">Retiring a Business License</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-treasury-rpt-payment.html">Paying Real Property Taxes</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-treasury-transtax-payment.html">Paying Transfer Taxes</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-treasury-rpt-cert.html">Certificate of Real Property Tax Payment</a></li>
      </ul>
    </section>
  </>
}
